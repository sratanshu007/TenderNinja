"""Command line.

One PDF or link:
    python -m bid_reader.cli bid.pdf
    python -m bid_reader.cli https://bidplus.gem.gov.in/showbidDocument/10230065

All tenders in the scraper's database (reads detail_url, writes table tender_conditions;
the scraper's own tables are never changed):
    python -m bid_reader.cli --db ../gem_up_etender_scraper/tenders.db --limit 50
"""
from __future__ import annotations

import argparse
import json
import logging
import random
import sqlite3
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from bid_reader.extract import extract_conditions
from bid_reader.fetch import download_pdf

log = logging.getLogger("bid_reader")


def one(target: str) -> dict:
    data = download_pdf(target) if target.startswith("http") else Path(target).read_bytes()
    return extract_conditions(data)


def enrich_db(db_path: str, limit: int, only_open: bool, refresh: bool, delay: float):
    con = sqlite3.connect(db_path)
    con.execute(
        """CREATE TABLE IF NOT EXISTS tender_conditions (
            portal TEXT NOT NULL, tender_id TEXT NOT NULL, source_url TEXT,
            status TEXT NOT NULL, error TEXT, conditions_json TEXT, read_at TEXT NOT NULL,
            PRIMARY KEY (portal, tender_id))"""
    )
    where = ["t.portal = 'GEM'", "t.detail_url LIKE 'https://bidplus.gem.gov.in/%'"]
    if only_open:
        where.append("t.status = 'Active'")
    if not refresh:
        where.append("(c.tender_id IS NULL OR c.status != 'ok')")
    rows = con.execute(
        f"""SELECT t.portal, t.tender_id, t.detail_url FROM tenders t
            LEFT JOIN tender_conditions c ON c.portal = t.portal AND c.tender_id = t.tender_id
            WHERE {' AND '.join(where)} ORDER BY t.closing_date LIMIT ?""",
        (limit,),
    ).fetchall()
    log.info("%s tenders to read", len(rows))
    ok = failed = 0
    for i, (portal, tid, url) in enumerate(rows, 1):
        try:
            res = extract_conditions(download_pdf(url))
            status, err, payload = "ok", None, json.dumps(res, ensure_ascii=False)
            ok += 1
            log.info("[%s/%s] %s: %s fields", i, len(rows), tid, res["fields_found"])
        except Exception as exc:
            status, err, payload = "failed", str(exc)[:500], None
            failed += 1
            log.warning("[%s/%s] %s failed: %s", i, len(rows), tid, exc)
        con.execute(
            """INSERT INTO tender_conditions (portal, tender_id, source_url, status, error, conditions_json, read_at)
               VALUES (?,?,?,?,?,?,?)
               ON CONFLICT(portal, tender_id) DO UPDATE SET source_url=excluded.source_url, status=excluded.status,
               error=excluded.error, conditions_json=COALESCE(excluded.conditions_json, conditions_json),
               read_at=excluded.read_at""",
            (portal, tid, url, status, err, payload, datetime.now(timezone.utc).isoformat()),
        )
        con.commit()
        if i < len(rows):
            time.sleep(delay + random.random() * delay)
    con.close()
    print(json.dumps({"read": ok, "failed": failed}))


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    p = argparse.ArgumentParser(description="Read GeM bid documents and extract EMD, turnover, experience etc.")
    p.add_argument("target", nargs="?", help="PDF file or GeM bid document link")
    p.add_argument("--db", help="scraper SQLite database (tenders.db)")
    p.add_argument("--limit", type=int, default=50)
    p.add_argument("--all", action="store_true", help="also closed tenders (default: only open)")
    p.add_argument("--refresh", action="store_true", help="read again even if already read")
    p.add_argument("--delay", type=float, default=3.0, help="seconds between downloads")
    a = p.parse_args()
    if a.db:
        enrich_db(a.db, a.limit, not a.all, a.refresh, a.delay)
    elif a.target:
        print(json.dumps(one(a.target), ensure_ascii=False, indent=2))
    else:
        p.print_help()
        sys.exit(1)


if __name__ == "__main__":
    main()
