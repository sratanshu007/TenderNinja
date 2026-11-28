"""Orchestration & APScheduler jobs with isolated portal execution."""
from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from pathlib import Path

from apscheduler.schedulers.blocking import BlockingScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger

from config.settings import BASE_DIR, settings
from database.connection import get_db
from database.models import ScrapeJob, ScrapeLog, Tender, TenderSource
from database.supabase_sync import SupabaseAppBridge
from extraction.pdf_parser import clean_pdf_text
from scrapers.base_scraper import BaseScraper
from scrapers.gem_scraper import GemScraper
from scrapers.up_tender_scraper import UpTenderScraper
from services.change_detector import save_tenders_with_history
from services.deduplication import deduplicate_tenders

log = logging.getLogger("scheduler.jobs")


def run_portal_scrape(
    portal: str,
    *,
    job_name: str = "discovery",
    keywords: list[str] | None = None,
    enrich_pdfs: bool = True,
    sync_supabase: bool = True,
) -> dict:
    """Runs a single portal scraper safely; failures never crash other portals."""
    bridge = SupabaseAppBridge()
    kw_list = keywords or (bridge.fetch_active_keywords() if sync_supabase else list(settings.gem_keywords))

    scraper_cls: type[BaseScraper] = GemScraper if portal.upper() == "GEM" else UpTenderScraper
    started_at = datetime.now(timezone.utc)

    with get_db() as db:
        job = ScrapeJob(job_name=job_name, source_portal=portal.upper(), status="running", started_at=started_at)
        db.add(job)
        db.flush()

        scraper = scraper_cls()
        try:
            res = scraper.scrape(keywords=kw_list, enrich_pdfs=enrich_pdfs)
        finally:
            scraper.close()

        unique_items, dup_count = deduplicate_tenders(res.tenders)
        if dup_count:
            db.add(
                ScrapeLog(
                    job_id=job.id,
                    source_portal=portal.upper(),
                    level="INFO",
                    event_type="duplicate",
                    message=f"Merged {dup_count} duplicate tender records in batch",
                )
            )

        persisted = save_tenders_with_history(db, unique_items, job_id=job.id)
        for err in res.errors:
            db.add(
                ScrapeLog(
                    job_id=job.id,
                    source_portal=portal.upper(),
                    level="ERROR",
                    event_type="blocked" if res.blocked_reason else "request_failed",
                    message=err,
                )
            )

        job.finished_at = datetime.now(timezone.utc)
        job.tenders_found = len(unique_items)
        job.tenders_new = persisted.new_count
        job.tenders_updated = persisted.updated_count
        job.corrigenda_found = persisted.corrigenda_count
        job.errors_count = len(res.errors)
        job.status = "blocked" if res.blocked_reason else ("failed" if res.errors and not unique_items else "completed")

        src = db.query(TenderSource).filter_by(code=portal.upper()).first()
        if src:
            src.last_scraped_at = job.finished_at

        stats = {
            "portal": portal.upper(),
            "status": job.status,
            "found": job.tenders_found,
            "new": job.tenders_new,
            "updated": job.tenders_updated,
            "corrigenda": job.corrigenda_found,
            "duplicates_merged": dup_count,
            "errors": job.errors_count,
            "blocked_reason": res.blocked_reason,
        }

        if sync_supabase and bridge.configured:
            try:
                sync_res = bridge.sync_tenders(persisted.all_tenders)
                stats["supabase_synced"] = sync_res["synced"]
                stats["supabase_corrigenda"] = sync_res["corrigenda"]
                match_res = bridge.match_active_businesses(sync_res.get("rows", []))
                stats["matches_created"] = match_res["matched"]
            except Exception as exc:
                res.errors.append(f"Supabase sync: {exc}")
                log.error("Supabase sync failed for %s: %s", portal, exc)
            bridge.log_run(f"py-{job_name}-{portal.lower()}", started_at, stats, res.errors)

        log.info("Job %s [%s] finished: %s", job_name, portal.upper(), stats)
        export_latest_json(db)
        return stats


def _clean_summary(r: Tender) -> str | None:
    """Purane broken PDF text ko saaf karke readable summary banata hai."""
    raw = r.work_description or ""
    if raw and not any(ord(c) < 32 and c not in "\n\t" for c in raw) and "बडबड" not in raw:
        return raw
    lines = [f"• Item: {r.title}"]
    if r.estimated_value is not None:
        lines.append(f"• Estimated Value: ₹{r.estimated_value:,.0f}")
    if r.emd_amount is not None:
        lines.append(f"• EMD Amount: ₹{r.emd_amount:,.0f}")
    if r.turnover_req_lakh is not None:
        lines.append(f"• Min Annual Turnover: ₹{r.turnover_req_lakh:g} Lakh")
    if r.experience_req_years is not None:
        lines.append(f"• Past Experience Required: {r.experience_req_years:g} Year(s)")
    if r.mse_exemption is not None:
        lines.append(f"• MSE Exemption: {'Yes' if r.mse_exemption else 'No'}")
    if r.startup_exemption is not None:
        lines.append(f"• Startup Exemption: {'Yes' if r.startup_exemption else 'No'}")
    if r.required_documents:
        lines.append(f"• Required Documents: {', '.join(r.required_documents[:8])}")
    if len(lines) == 1 and raw:
        cleaned = clean_pdf_text(raw)
        if cleaned:
            lines.append(" ".join(cleaned.splitlines()[:6])[:600])
    return "\n".join(lines)


def export_latest_json(db, limit: int = 200) -> Path:
    """Exports latest scraped tenders to latest_tenders.json for local app preview."""
    rows = db.query(Tender).order_by(Tender.collected_at.desc()).limit(limit).all()
    out = [
        {
            "id": str(r.id),
            "source": r.source_portal,
            "external_id": r.tender_id,
            "title": r.title,
            "ministry": r.ministry,
            "department": r.department,
            "organisation": r.organization,
            "location": ", ".join(p for p in (r.city, r.state) if p) or None,
            "quantity": r.quantity,
            "end_date": r.bid_closing_date.isoformat() if r.bid_closing_date else None,
            "prev_end_date": None,
            "corrigendum_at": None,
            "est_value": r.estimated_value,
            "emd": r.emd_amount,
            "turnover_req_lakh": r.turnover_req_lakh,
            "experience_req_years": r.experience_req_years,
            "mse_exemption": r.mse_exemption,
            "startup_exemption": r.startup_exemption,
            "mse_preference": r.mse_preference,
            "link": r.notice_url,
            "summary_hi": _clean_summary(r),
            "summary_en": _clean_summary(r),
            "documents": r.required_documents or [],
            "keywords_hit": r.keywords_hit or [],
        }
        for r in rows
    ]
    out_path = BASE_DIR / "latest_tenders.json"
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    return out_path


def run_all_portals(job_name: str = "discovery", keywords: list[str] | None = None, enrich_pdfs: bool = True, sync_supabase: bool = True) -> list[dict]:
    """Runs enabled portal scrapers independently so one failure never stops the other."""
    portals = []
    if settings.gem_enabled:
        portals.append("GEM")
    if settings.up_enabled:
        portals.append("UP")
    results = []
    for portal in portals:
        try:
            results.append(run_portal_scrape(portal, job_name=job_name, keywords=keywords, enrich_pdfs=enrich_pdfs, sync_supabase=sync_supabase))
        except Exception as exc:
            log.exception("Unhandled error in %s scraper: %s", portal, exc)
            results.append({"portal": portal, "status": "failed", "error": str(exc)})
    return results


def start_scheduler() -> None:
    """Starts APScheduler for 30-min discovery, corrigendum checks, and daily full refresh."""
    sched = BlockingScheduler(timezone="Asia/Kolkata")
    sched.add_job(
        lambda: run_all_portals(job_name="discovery", enrich_pdfs=True),
        IntervalTrigger(minutes=settings.discovery_interval_minutes),
        id="discovery_30m",
        max_instances=1,
    )
    sched.add_job(
        lambda: run_all_portals(job_name="corrigendum_check", enrich_pdfs=False),
        IntervalTrigger(minutes=settings.corrigendum_interval_minutes),
        id="corrigendum_check",
        max_instances=1,
    )
    sched.add_job(
        lambda: run_all_portals(job_name="daily_full_refresh", enrich_pdfs=True),
        CronTrigger(hour=settings.full_refresh_hour_ist, minute=settings.full_refresh_minute_ist),
        id="daily_full_refresh",
        max_instances=1,
    )
    log.info(
        "Scheduler started: discovery every %dm, corrigenda every %dm, daily refresh %02d:%02d IST",
        settings.discovery_interval_minutes,
        settings.corrigendum_interval_minutes,
        settings.full_refresh_hour_ist,
        settings.full_refresh_minute_ist,
    )
    sched.start()
