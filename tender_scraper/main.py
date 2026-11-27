"""CLI entrypoint for TenderNinja Government Tender Scraper."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from config.settings import settings, setup_logging
from database.connection import get_db, init_db
from scheduler.jobs import run_all_portals, run_portal_scrape, start_scheduler
from services.search import search_tenders


def main() -> int:
    parser = argparse.ArgumentParser(description="TenderNinja Government Tender Scraper (GeM + UP e-Tender)")
    parser.add_argument("--init-db", action="store_true", help="Create database tables and seed portal sources")
    parser.add_argument("--portal", choices=["gem", "up", "all"], help="Run a specific portal scraper or all")
    parser.add_argument("--keywords", help="Comma-separated keywords override for GeM / filtering")
    parser.add_argument("--no-pdf", action="store_true", help="Skip downloading and parsing bid PDFs")
    parser.add_argument("--no-supabase", action="store_true", help="Skip syncing to TenderNinja Supabase backend")
    parser.add_argument("--schedule", action="store_true", help="Start recurring APScheduler jobs")
    parser.add_argument("--search", help="Search stored tenders by keyword")
    parser.add_argument("--state", help="Filter search by state")
    parser.add_argument("--city", help="Filter search by city")
    args = parser.parse_args()

    setup_logging(settings.log_level)
    init_db()

    if args.init_db and not (args.portal or args.schedule or args.search):
        print("Database initialized successfully.")
        return 0

    if args.search or args.state or args.city:
        kws = [k.strip() for k in args.search.split(",")] if args.search else None
        with get_db() as db:
            rows = search_tenders(db, keywords=kws, state=args.state, city=args.city, limit=25)
            out = [
                {
                    "tender_id": r.tender_id,
                    "source": r.source_portal,
                    "title": r.title,
                    "department": r.department or r.organization,
                    "estimated_value": r.estimated_value,
                    "bid_closing_date": r.bid_closing_date.isoformat() if r.bid_closing_date else None,
                    "notice_url": r.notice_url,
                }
                for r in rows
            ]
            print(json.dumps(out, indent=2, ensure_ascii=False))
        return 0

    if args.schedule:
        start_scheduler()
        return 0

    if args.portal:
        kws = [k.strip() for k in args.keywords.split(",") if k.strip()] if args.keywords else None
        sync = not args.no_supabase
        enrich = not args.no_pdf
        if args.portal == "all":
            res = run_all_portals(keywords=kws, enrich_pdfs=enrich, sync_supabase=sync)
        else:
            res = [run_portal_scrape(args.portal.upper(), keywords=kws, enrich_pdfs=enrich, sync_supabase=sync)]
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0

    parser.print_help()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
