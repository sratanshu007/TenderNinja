"""Resumable, INSERT-ONLY backfill of GeM's open-bid LISTING (title, items, department, dates, link).

* One sitting = at most --pages pages (default 300) and --max-minutes minutes (default 35).
* Progress is saved after EVERY page in backfill_state.json, so the next run continues where this one stopped
  (it steps back RESUME_OVERLAP = 1 page, because new bids push older ones to later pages).
* INSERT-ONLY: a tender that is already stored is never changed - not a field, not last_seen_at.
* Stops at the first sign of blocking (HTTP 403/429, CAPTCHA, block page) and then refuses to run again until
  settings.block_cooldown_hours have passed.
* Uses the same Chrome profile as the normal scraper, so do not run both at the same time.

Run from the gem_up_etender_scraper folder:
    python -m app.backfill                 one sitting (300 pages)
    python -m app.backfill --pages 100     a smaller sitting
    python -m app.backfill --status        only show progress
    python -m app.backfill --verify        compare stored open bids with GeM's own total (1 request)
    python -m app.backfill --rescan        start again from page 1 to fill gaps (insert-only, so safe)
    python -m app.backfill --fresh         after the backfill is complete: only fetch NEW bids (newest first),
                                           stops at the first page whose bids are all stored already
"""
import argparse
import json
import logging
import math
import os
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright
from sqlalchemy import select

from app.collectors.common import browser_context_kwargs, dump_debug, polite_delay, retry
from app.collectors.gem import API_FETCH_JS, CSRF_COOKIE, CSRF_FIELD, BlockedError, GeMCollector, normalize_gem_doc
from app.config import settings
from app.database import SessionLocal, init_db
from app.models import Tender
from app.normalization import map_fields

log = logging.getLogger("backfill")

STATE_FILE = Path("backfill_state.json")
SORT = "Bid-Start-Date-Latest"  # newest bids first
RESUME_OVERLAP = 1  # pages to step back when resuming (keeps repeat fetches to ~1 page per sitting)
PAGE_SIZE = 10  # GeM returns 10 bids per page
MAX_PAGES_HARD_CAP = 500  # one sitting never goes beyond this


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ---------------------------------------------------------------- progress file
def load_state() -> dict:
    try:
        state = json.loads(STATE_FILE.read_text(encoding="utf-8"))
        if isinstance(state, dict):
            return state
    except (OSError, ValueError):
        pass
    return {
        "next_page": 1,
        "total_found": None,
        "inserted": 0,
        "skipped_existing": 0,
        "complete": False,
        "blocked_until": None,
        "last_error": None,
        "sittings": [],
    }


def save_state(state: dict) -> None:
    tmp = STATE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, indent=2), encoding="utf-8")
    os.replace(tmp, STATE_FILE)


def describe(state: dict) -> str:
    total = state.get("total_found")
    nxt = int(state.get("next_page") or 1)
    lines = [f"next page: {nxt}", f"inserted so far: {state.get('inserted', 0)}",
             f"already stored (skipped): {state.get('skipped_existing', 0)}"]
    if total:
        pages = math.ceil(int(total) / PAGE_SIZE)
        lines.append(f"GeM open bids: {total} (~{pages} pages), remaining pages: ~{max(0, pages - nxt + 1)}")
    if state.get("complete"):
        lines.append("status: COMPLETE")
    if state.get("blocked_until"):
        lines.append(f"blocked until: {state['blocked_until']}")
    if state.get("last_error"):
        lines.append(f"last error: {state['last_error']}")
    return "\n".join(lines)


# ---------------------------------------------------------------- insert-only save
def insert_new(records: list[dict]) -> tuple[int, int]:
    """Stores only tenders that are not in the database yet. Returns (inserted, skipped_existing)."""
    items = []
    for raw in records:
        item = map_fields(raw, "GEM", attachments=raw.get("attachment_urls") or [])
        if item.get("tender_id"):
            items.append(item)
    if not items:
        return 0, 0
    ids = [i["tender_id"] for i in items]
    inserted = 0
    with SessionLocal() as db:
        existing = set(db.scalars(select(Tender.tender_id).where(Tender.portal == "GEM", Tender.tender_id.in_(ids))).all())
        now = _now()
        handled: set[str] = set()
        for item in items:
            tid = item["tender_id"]
            if tid in existing or tid in handled:
                continue
            handled.add(tid)
            item["last_seen_at"] = now
            item["scraped_at"] = now
            db.add(Tender(**item))
            inserted += 1
        db.commit()
    return inserted, len(items) - inserted


def count_open_stored() -> int:
    """Open GeM bids currently stored (not closed, closing date still in the future or unknown)."""
    from sqlalchemy import func, or_
    with SessionLocal() as db:
        return int(db.scalar(select(func.count()).select_from(Tender).where(
            Tender.portal == "GEM", Tender.status != "Closed",
            or_(Tender.closing_date.is_(None), Tender.closing_date >= _now()))) or 0)


def verify_report(stored: int, total: int | None) -> str:
    if not total:
        return "Could not read GeM's total."
    missing = total - stored
    pct = 100.0 * stored / total if total else 0.0
    line = f"GeM open bids: {total} | stored open bids: {stored} | coverage: {pct:.1f}%"
    if missing > max(50, total // 100):
        return line + f"\nAbout {missing} bids are missing. Run `python -m app.backfill --rescan` and continue the daily sittings to fill the gaps."
    return line + "\nCoverage is good (within 1%). New bids that appeared meanwhile will come with the daily update."


# ---------------------------------------------------------------- the sitting
class GeMBackfill(GeMCollector):
    def peek_total(self) -> int | None:
        """One request: how many open bids GeM says it has right now."""
        with sync_playwright() as p:
            browser = p.chromium.launch_persistent_context(
                settings.browser_profile_dir + "/gem", headless=self.headless,
                args=["--disable-blink-features=AutomationControlled"],
                ignore_default_args=["--enable-automation"],
                **browser_context_kwargs(),
            )
            try:
                page = browser.new_page()
                nav = retry(lambda: page.goto(settings.gem_base_url.rstrip("/") + "/all-bids",
                                              wait_until="domcontentloaded", timeout=90000), "open GeM all-bids")
                reason = self._check_block(page, nav_status=getattr(nav, "status", None))
                if reason:
                    raise BlockedError(reason)
                try:
                    page.wait_for_load_state("networkidle", timeout=20000)
                except Exception:
                    pass
                csrf = next((c["value"] for c in browser.cookies() if c["name"] == CSRF_COOKIE), "")
                payload = {"page": 1, "param": {"searchBid": "", "searchType": "fullText"},
                           "filter": {"bidStatusType": "ongoing_bids", "byType": "all", "highBidValue": "",
                                      "byEndDate": {"from": "", "to": ""}, "sort": SORT}}
                res = page.evaluate(API_FETCH_JS, {"payload": payload, "csrfName": CSRF_FIELD, "csrfValue": csrf})
                if res.get("status") in (403, 429):
                    raise BlockedError(f"GeM returned HTTP {res.get('status')} on all-bids-data")
                data = json.loads(res.get("text") or "{}")
                inner = (data.get("response") or {}).get("response") or {}
                return int(inner.get("numFound") or 0) or None
            finally:
                browser.close()

    def sitting(self, state: dict, max_pages: int, max_seconds: float, fresh: bool = False) -> dict:
        deadline = time.monotonic() + max_seconds
        nxt = int(state.get("next_page") or 1)
        # fresh = only the newest bids: always from page 1, and the backfill progress is left untouched
        start_page = 1 if fresh else (max(1, nxt - RESUME_OVERLAP) if nxt > 1 else 1)
        result = {"started": _now().isoformat(), "pages": 0, "inserted": 0, "skipped": 0,
                  "ended": "page limit", "mode": "fresh" if fresh else "backfill"}
        blocked = {"reason": None}
        gem_host = urlparse(settings.gem_base_url).hostname or "bidplus.gem.gov.in"

        with sync_playwright() as p:
            browser = p.chromium.launch_persistent_context(
                settings.browser_profile_dir + "/gem", headless=self.headless,
                args=["--disable-blink-features=AutomationControlled"],
                ignore_default_args=["--enable-automation"],
                **browser_context_kwargs(),
            )
            try:
                page = browser.new_page()

                def on_response(response):
                    try:
                        host = urlparse(response.url).hostname or ""
                        if response.status in (403, 429) and gem_host in host and \
                                response.request.resource_type in ("document", "xhr", "fetch"):
                            blocked["reason"] = f"GeM returned HTTP {response.status} on {response.url}"
                    except Exception:
                        pass

                page.on("response", on_response)
                base = settings.gem_base_url.rstrip("/")
                nav = retry(lambda: page.goto(base + "/all-bids", wait_until="domcontentloaded", timeout=90000),
                            "open GeM all-bids")
                reason = self._check_block(page, nav_status=getattr(nav, "status", None), blocked_reason=blocked["reason"])
                if reason:
                    raise BlockedError(reason)
                try:
                    page.wait_for_load_state("networkidle", timeout=20000)
                except Exception:
                    pass
                csrf = next((c["value"] for c in browser.cookies() if c["name"] == CSRF_COOKIE), "")

                while result["pages"] < max_pages:
                    if time.monotonic() >= deadline:
                        result["ended"] = "time limit"
                        break
                    page_no = start_page + result["pages"]
                    payload = {
                        "page": page_no,
                        "param": {"searchBid": "", "searchType": "fullText"},
                        "filter": {"bidStatusType": "ongoing_bids", "byType": "all", "highBidValue": "",
                                   "byEndDate": {"from": "", "to": ""}, "sort": SORT},
                    }
                    res = page.evaluate(API_FETCH_JS, {"payload": payload, "csrfName": CSRF_FIELD, "csrfValue": csrf})
                    status = res.get("status")
                    if status in (403, 429):
                        raise BlockedError(f"GeM returned HTTP {status} on all-bids-data (page {page_no})")
                    reason = self._check_block(page, blocked_reason=blocked["reason"])
                    if reason:
                        raise BlockedError(reason)
                    if status != 200:
                        raise RuntimeError(f"GeM answered HTTP {status} on page {page_no}")
                    try:
                        data = json.loads(res.get("text") or "")
                    except ValueError:
                        dump_debug(page, "backfill-bad-json")
                        raise RuntimeError(f"GeM did not return JSON on page {page_no} (possible block page)")
                    inner = (data.get("response") or {}).get("response") if isinstance(data, dict) else None
                    if not isinstance(inner, dict) or "docs" not in inner:
                        raise RuntimeError(f"Unexpected GeM answer on page {page_no}")

                    docs = inner.get("docs") or []
                    records = []
                    for doc in docs:
                        rec = normalize_gem_doc(doc)
                        if rec:
                            rec["_source"] = "json"
                            records.append(rec)
                    ins, skipped = insert_new(records)

                    try:
                        total = int(inner.get("numFound") or 0)
                    except (TypeError, ValueError):
                        total = 0
                    result["pages"] += 1
                    result["inserted"] += ins
                    result["skipped"] += skipped
                    log.info("page %s: %s new, %s already stored (sitting: %s pages, %s new)",
                             page_no, ins, skipped, result["pages"], result["inserted"])

                    last_page = not docs or (total and int(inner.get("start") or 0) + len(docs) >= total)
                    if fresh:
                        # newest first: the first page that holds nothing new means we have caught up
                        if ins == 0 and skipped > 0:
                            result["ended"] = "caught up"
                            break
                        if last_page:
                            result["ended"] = "reached the last page"
                            break
                        polite_delay()
                        continue

                    state["next_page"] = page_no + 1
                    state["inserted"] = int(state.get("inserted", 0)) + ins
                    state["skipped_existing"] = int(state.get("skipped_existing", 0)) + skipped
                    if total:
                        state["total_found"] = total
                    state["last_error"] = None
                    if last_page:
                        state["complete"] = True
                        result["ended"] = "reached the last page"
                        save_state(state)
                        break
                    save_state(state)
                    polite_delay()
            finally:
                browser.close()
        return result


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    ap = argparse.ArgumentParser(description="Resumable insert-only backfill of GeM's open-bid listing")
    ap.add_argument("--pages", type=int, default=300, help="max pages in this sitting (default 300)")
    ap.add_argument("--max-minutes", type=int, default=35, help="time limit of this sitting (default 35)")
    ap.add_argument("--headless", action=argparse.BooleanOptionalAction, default=None)
    ap.add_argument("--status", action="store_true", help="only show progress")
    ap.add_argument("--verify", action="store_true", help="compare stored open bids with GeM's total (1 request)")
    ap.add_argument("--rescan", action="store_true", help="start again from page 1 to fill gaps (insert-only)")
    ap.add_argument("--fresh", action="store_true", help="only fetch NEW bids (newest first, stops when caught up)")
    args = ap.parse_args()

    state = load_state()
    if args.status:
        print(describe(state))
        return 0
    if args.rescan:
        state.update({"next_page": 1, "complete": False, "blocked_until": None, "last_error": None})
        save_state(state)
        print("Restarted from page 1. Existing tenders are never changed; only missing ones get added.")
        return 0
    if args.verify:
        until = state.get("blocked_until")
        if until and _now() < datetime.fromisoformat(until):
            print(f"Cooling down after a block - not running before {until}.")
            return 3
        init_db()
        try:
            total = GeMBackfill(args.headless).peek_total()
        except BlockedError as exc:
            state["blocked_until"] = (_now() + timedelta(hours=settings.block_cooldown_hours)).isoformat()
            state["last_error"] = f"BLOCKED: {exc}"
            save_state(state)
            print(f"GeM looks like it is blocking us ({exc}). Cooling down.")
            return 2
        print(verify_report(count_open_stored(), total))
        return 0
    if state.get("complete") and not args.fresh:
        print("Backfill is already complete.\n" + describe(state))
        return 0
    until = state.get("blocked_until")
    if until:
        try:
            if _now() < datetime.fromisoformat(until):
                print(f"Cooling down after a block - not running before {until}.")
                return 3
        except ValueError:
            pass
        state["blocked_until"] = None

    init_db()
    max_pages = max(1, min(int(args.pages), MAX_PAGES_HARD_CAP))
    if args.fresh:
        max_pages = min(max_pages, 200)
    collector = GeMBackfill(args.headless)
    result = None
    code = 0
    before_page = int(state.get("next_page") or 1)
    before_inserted = int(state.get("inserted", 0))

    def partial(ended: str) -> dict:
        # a sitting that stops with an error still keeps every page it finished
        return {"started": _now().isoformat(), "pages": max(0, int(state.get("next_page") or 1) - before_page),
                "inserted": int(state.get("inserted", 0)) - before_inserted, "skipped": None, "ended": ended}
    try:
        result = collector.sitting(state, max_pages, max(60, args.max_minutes * 60), fresh=args.fresh)
    except BlockedError as exc:
        until_dt = _now() + timedelta(hours=settings.block_cooldown_hours)
        state["blocked_until"] = until_dt.isoformat()
        state["last_error"] = f"BLOCKED: {exc}"
        log.error("GeM looks like it is blocking us (%s). Stopping; cooling down until %s.", exc, until_dt.isoformat())
        result = partial("blocked")
        code = 2
    except Exception as exc:  # network error, layout change... progress up to the last page is already saved
        state["last_error"] = str(exc)[:300]
        log.error("Sitting stopped: %s", exc)
        result = partial("error")
        code = 1
    state["sittings"] = (state.get("sittings") or [])[-29:] + [result]
    save_state(state)
    print(describe(state))
    return code


if __name__ == "__main__":
    raise SystemExit(main())
