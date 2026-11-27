"""Bridge between Python tender_scraper and the TenderNinja Supabase backend."""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

import httpx

from config.settings import settings
from database.models import Tender

log = logging.getLogger(__name__)


class SupabaseAppBridge:
    """Syncs scraped tenders and job logs to TenderNinja's Supabase tables."""

    def __init__(self, url: str | None = None, service_key: str | None = None) -> None:
        self.url = (url or settings.supabase_url).rstrip("/")
        self.key = (service_key or settings.supabase_service_key).strip()

    @property
    def configured(self) -> bool:
        return bool(self.url and self.key)

    def _headers(self, prefer: str | None = None) -> dict[str, str]:
        h = {
            "apikey": self.key,
            "Authorization": f"Bearer {self.key}",
            "Content-Type": "application/json",
        }
        if prefer:
            h["Prefer"] = prefer
        return h

    def fetch_active_keywords(self) -> list[str]:
        """Fetches unique keywords from active businesses in TenderNinja."""
        if not self.configured:
            return list(settings.gem_keywords)
        try:
            with httpx.Client(timeout=20) as client:
                res = client.get(
                    f"{self.url}/rest/v1/businesses",
                    params={"select": "keywords,sources", "active": "eq.true"},
                    headers=self._headers(),
                )
                res.raise_for_status()
                kws: set[str] = set()
                for row in res.json():
                    if "GEM" in (row.get("sources") or []):
                        for kw in row.get("keywords") or []:
                            clean = str(kw).strip().lower()
                            if clean:
                                kws.add(clean)
                return sorted(kws) if kws else list(settings.gem_keywords)
        except Exception as exc:
            log.warning("Could not fetch Supabase keywords, using defaults: %s", exc)
            return list(settings.gem_keywords)

    def sync_tenders(self, tenders: list[Tender]) -> dict[str, Any]:
        """Upserts tenders into public.tenders (unique on source, external_id) and returns synced rows."""
        if not self.configured or not tenders:
            return {"synced": 0, "corrigenda": 0, "rows": []}

        synced_rows: list[dict[str, Any]] = []
        corrigenda = 0
        with httpx.Client(timeout=30) as client:
            for i in range(0, len(tenders), 100):
                chunk = tenders[i : i + 100]
                src = chunk[0].source_portal
                ext_ids = ",".join(f'"{t.tender_id}"' for t in chunk)
                ex_res = client.get(
                    f"{self.url}/rest/v1/tenders",
                    params={
                        "select": "external_id,end_date,keywords_hit",
                        "source": f"eq.{src}",
                        "external_id": f"in.({ext_ids})",
                    },
                    headers=self._headers(),
                )
                existing = {r["external_id"]: r for r in (ex_res.json() if ex_res.is_success else [])}

                payload: list[dict[str, Any]] = []
                for t in chunk:
                    old = existing.get(t.tender_id)
                    merged_kws = sorted(
                        {*(old.get("keywords_hit") or [] if old else []), *(t.keywords_hit or [])}
                    )
                    loc = ", ".join(p for p in (t.city, t.state) if p) or None
                    row: dict[str, Any] = {
                        "source": t.source_portal,
                        "external_id": t.tender_id,
                        "title": t.title,
                        "ministry": t.ministry,
                        "department": t.department,
                        "organisation": t.organization,
                        "location": loc,
                        "quantity": t.quantity,
                        "start_date": t.bid_start_date.isoformat() if t.bid_start_date else None,
                        "end_date": t.bid_closing_date.isoformat() if t.bid_closing_date else None,
                        "est_value": t.estimated_value,
                        "emd": t.emd_amount,
                        "turnover_req_lakh": t.turnover_req_lakh,
                        "experience_req_years": t.experience_req_years,
                        "mse_exemption": t.mse_exemption,
                        "startup_exemption": t.startup_exemption,
                        "mse_preference": t.mse_preference,
                        "doc_url": t.documents[0].document_url if t.documents else None,
                        "link": t.notice_url,
                        "documents": t.required_documents,
                        "keywords_hit": merged_kws,
                        "raw": t.raw_payload,
                    }
                    if old and old.get("end_date") and t.bid_closing_date:
                        old_dt = datetime.fromisoformat(old["end_date"].replace("Z", "+00:00"))
                        new_dt = (
                            t.bid_closing_date
                            if t.bid_closing_date.tzinfo
                            else t.bid_closing_date.replace(tzinfo=timezone.utc)
                        )
                        if int(old_dt.timestamp()) != int(new_dt.timestamp()):
                            row["prev_end_date"] = old["end_date"]
                            row["corrigendum_at"] = datetime.now(timezone.utc).isoformat()
                            corrigenda += 1
                    payload.append(row)

                up_res = client.post(
                    f"{self.url}/rest/v1/tenders",
                    params={"on_conflict": "source,external_id"},
                    headers=self._headers("resolution=merge-duplicates,return=representation"),
                    json=payload,
                )
                up_res.raise_for_status()
                synced_rows.extend(up_res.json())

        return {"synced": len(synced_rows), "corrigenda": corrigenda, "rows": synced_rows}

    @staticmethod
    def evaluate_match(biz: dict[str, Any], tender: dict[str, Any]) -> dict[str, Any] | None:
        """Rule-based keyword & eligibility matching for one business and one tender."""
        sources = biz.get("sources") or ["GEM", "UP"]
        if tender.get("source") not in sources:
            return None

        kws = [str(k).strip().lower() for k in (biz.get("keywords") or []) if str(k).strip()]
        if not kws:
            return None

        hay = " ".join(
            str(x or "")
            for x in (
                tender.get("title"),
                tender.get("department"),
                tender.get("organisation"),
                " ".join(tender.get("keywords_hit") or []),
            )
        ).lower()

        excludes = [str(w).strip().lower() for w in (biz.get("exclude_words") or []) if str(w).strip()]
        if any(w in hay for w in excludes):
            return None

        matched_kws = [k for k in kws if k in hay]
        if not matched_kws:
            return None

        # Budget & eligibility checks
        max_val_lakh = biz.get("max_value_lakh")
        est_val = tender.get("est_value")
        if max_val_lakh is not None and est_val is not None and float(est_val) > float(max_val_lakh) * 1e5:
            return None

        exempt = bool(
            (biz.get("is_mse") and tender.get("mse_exemption"))
            or (biz.get("is_startup") and tender.get("startup_exemption"))
        )
        t_req = tender.get("turnover_req_lakh")
        b_turn = biz.get("turnover_lakh")
        if t_req is not None and b_turn is not None and float(t_req) > float(b_turn) and not exempt:
            return None

        e_req = tender.get("experience_req_years")
        b_exp = biz.get("experience_years")
        if e_req is not None and b_exp is not None and float(e_req) > float(b_exp) and not exempt:
            return None

        uncertain = (est_val is None and max_val_lakh is not None) or (t_req is not None and b_turn is None and not exempt)
        verdict = "maybe" if uncertain else "eligible"
        score = min(95, 70 + len(matched_kws) * 10) if verdict == "eligible" else 65
        kw_str = ", ".join(matched_kws[:3])
        return {
            "business_id": biz["id"],
            "tender_id": tender["id"],
            "verdict": verdict,
            "score": score,
            "reason_hi": f'आपके कीवर्ड "{kw_str}" से मैच करता है।',
            "reason_en": f'Matches your keyword "{kw_str}".',
            "status": "new",
        }

    def match_active_businesses(self, synced_rows: list[dict[str, Any]]) -> dict[str, int]:
        """Matches synced tenders against active businesses and inserts into public.matches."""
        if not self.configured or not synced_rows:
            return {"matched": 0}
        with httpx.Client(timeout=30) as client:
            b_res = client.get(
                f"{self.url}/rest/v1/businesses",
                params={
                    "select": "id,keywords,exclude_words,sources,max_value_lakh,turnover_lakh,experience_years,is_mse,is_startup",
                    "active": "eq.true",
                },
                headers=self._headers(),
            )
            b_res.raise_for_status()
            businesses = b_res.json()

            matches: list[dict[str, Any]] = []
            for biz in businesses:
                for tender in synced_rows:
                    m = self.evaluate_match(biz, tender)
                    if m:
                        matches.append(m)

            if not matches:
                return {"matched": 0}

            created = 0
            for i in range(0, len(matches), 100):
                chunk = matches[i : i + 100]
                m_res = client.post(
                    f"{self.url}/rest/v1/matches",
                    params={"on_conflict": "business_id,tender_id"},
                    headers=self._headers("resolution=ignore-duplicates,return=minimal"),
                    json=chunk,
                )
                m_res.raise_for_status()
                created += len(chunk)
            return {"matched": created}

    def log_run(self, job: str, started_at: datetime, stats: dict[str, Any], errors: list[str]) -> None:
        """Writes a job run entry to public.run_logs for the Admin Dashboard."""
        if not self.configured:
            return
        try:
            with httpx.Client(timeout=15) as client:
                client.post(
                    f"{self.url}/rest/v1/run_logs",
                    headers=self._headers("return=minimal"),
                    json={
                        "job": job,
                        "started_at": started_at.isoformat(),
                        "finished_at": datetime.now(timezone.utc).isoformat(),
                        "stats": stats,
                        "errors": "\n".join(errors) if errors else None,
                    },
                )
        except Exception as exc:
            log.warning("Failed to write run_log to Supabase: %s", exc)
