from datetime import datetime, timezone
from sqlalchemy import delete, or_, select, update
from app.database import SessionLocal
from app.models import Tender, ScrapeRun
from app.normalization import map_fields
from app.collectors.gem import BlockedError, GeMCollector
from app.collectors.uptender import UPTenderCollector


def refresh_statuses(db=None) -> int:
    now = datetime.now(timezone.utc)
    if db is not None:
        res = db.execute(
            update(Tender)
            .where(Tender.closing_date < now, Tender.status == "Active")
            .values(status="Closed")
        )
        db.commit()
        return int(res.rowcount or 0)
    with SessionLocal() as session:
        res = session.execute(
            update(Tender)
            .where(Tender.closing_date < now, Tender.status == "Active")
            .values(status="Closed")
        )
        session.commit()
        return int(res.rowcount or 0)


def purge_closed(portal: str | None = None, db=None) -> int:
    now = datetime.now(timezone.utc)
    cond = or_(Tender.closing_date < now, Tender.status == "Closed")
    if portal:
        cond = cond & (Tender.portal == portal.upper())
    if db is not None:
        res = db.execute(delete(Tender).where(cond))
        db.commit()
        return int(res.rowcount or 0)
    with SessionLocal() as session:
        res = session.execute(delete(Tender).where(cond))
        session.commit()
        return int(res.rowcount or 0)


def save_records(portal, raw_records):
    inserted = updated = 0
    now = datetime.now(timezone.utc)
    with SessionLocal() as db:
        for raw in raw_records:
            attachments = raw.get("attachment_urls") or []
            item = map_fields(raw, portal, attachments=attachments)
            if not item.get("tender_id"):
                continue
            closing = item.get("closing_date")
            if closing is not None and closing < now:
                continue
            existing = db.scalar(select(Tender).where(Tender.portal == portal, Tender.tender_id == item["tender_id"]))
            if existing:
                for key, value in item.items():
                    if key in ("portal", "tender_id", "raw_data") or value in (None, "", []):
                        continue
                    setattr(existing, key, value)
                # FIX: merge raw data so a thin DOM-only record never wipes the full GeM JSON fields
                existing.raw_data = {**(existing.raw_data or {}), **(item.get("raw_data") or {})}
                existing.last_seen_at = now
                existing.scraped_at = now
                updated += 1
            else:
                item["last_seen_at"] = now
                item["scraped_at"] = now
                db.add(Tender(**item))
                inserted += 1
        db.commit()
    return inserted, updated


def run_collector(portal, keywords=None, max_pages=10, headless=None, run_id=None):
    purge_closed(portal)
    with SessionLocal() as db:
        if run_id is None:
            run = ScrapeRun(portal=portal, status="running")
            db.add(run)
            db.commit()
            db.refresh(run)
            run_id = run.id
        known_ids = set(
            db.scalars(
                select(Tender.tender_id).where(Tender.portal == portal, Tender.status == "Active")
            ).all()
        )

    def _on_page(page_no: int):
        with SessionLocal() as db:
            run = db.get(ScrapeRun, run_id)
            if run:
                run.pages_processed = page_no
                db.commit()

    collector = GeMCollector(headless) if portal == "GEM" else UPTenderCollector(headless)
    try:
        if portal == "GEM":
            records = collector.collect(
                keywords=keywords,
                max_pages=max_pages,
                known_ids=known_ids,
                on_page=_on_page,
            )
        else:
            records = collector.collect(keywords=keywords, max_pages=max_pages, on_page=_on_page)
        ins, upd = save_records(portal, records)
        refresh_statuses()
        purged_count = purge_closed(portal)
        with SessionLocal() as db:
            run = db.get(ScrapeRun, run_id)
            run.status = "completed"
            run.finished_at = datetime.now(timezone.utc)
            run.records_seen = len(records)
            run.records_inserted = ins
            run.records_updated = upd
            if getattr(collector, "run_errors", None):
                run.errors = list(collector.run_errors)
            run.notes = ("Collector completed." if records else
                         "Collector finished with 0 records - check the debug/ folder snapshot and run errors.")
            db.commit()
        return {
            "run_id": run_id,
            "portal": portal,
            "records_seen": len(records),
            "inserted": ins,
            "updated": upd,
            "status": "completed",
        }
    except BlockedError as exc:
        partial = getattr(exc, "partial_records", []) or []
        ins, upd = save_records(portal, partial) if partial else (0, 0)
        refresh_statuses()
        with SessionLocal() as db:
            run = db.get(ScrapeRun, run_id)
            run.status = "blocked"
            run.finished_at = datetime.now(timezone.utc)
            run.records_seen = len(partial)
            run.records_inserted = ins
            run.records_updated = upd
            run.errors = [str(exc)]
            db.commit()
        raise
    except Exception as exc:
        with SessionLocal() as db:
            run = db.get(ScrapeRun, run_id)
            run.status = "failed"
            run.finished_at = datetime.now(timezone.utc)
            run.errors = [str(exc)]
            db.commit()
        raise
