"""Exports GeM tenders from the scraper database as NDJSON, in id order, so the backend can import them in chunks.

    python -m app.export_listing --after-id 0 --limit 2000 --out rows.ndjson

Prints one JSON line:  {"fetched": N, "exported": M, "max_id": ID}
  fetched  = rows read (id > after_id)      exported = rows written (open bids only)
  max_id   = highest id read, i.e. the cursor for the next call.
Read-only: it never changes the scraper database.
"""
import argparse
import json
from datetime import datetime, timezone

from sqlalchemy import select

from app.database import SessionLocal, init_db
from app.models import Tender

FIELDS = ["tender_id", "title", "description", "department", "ministry", "location", "quantity", "estimated_value",
          "emd", "published_date", "closing_date", "status", "detail_url", "attachment_urls", "raw_data"]


def is_open(row: Tender, now: datetime) -> bool:
    if (row.status or "").lower() == "closed":
        return False
    closing = row.closing_date
    if closing is None:
        return True
    if closing.tzinfo is None:
        closing = closing.replace(tzinfo=timezone.utc)
    return closing >= now


def row_to_dict(row: Tender) -> dict:
    out = {"portal": "GEM"}
    for key in FIELDS:
        val = getattr(row, key)
        if hasattr(val, "isoformat"):
            val = val.isoformat()
        out[key] = val
    return out


def export(after_id: int, limit: int, out_path: str) -> dict:
    now = datetime.now(timezone.utc)
    fetched = exported = 0
    max_id = after_id
    with SessionLocal() as db, open(out_path, "w", encoding="utf-8") as fh:
        rows = db.scalars(
            select(Tender).where(Tender.portal == "GEM", Tender.id > after_id).order_by(Tender.id.asc()).limit(limit)
        ).all()
        for row in rows:
            fetched += 1
            max_id = max(max_id, row.id)
            if not is_open(row, now):
                continue
            fh.write(json.dumps(row_to_dict(row), ensure_ascii=False) + "\n")
            exported += 1
    return {"fetched": fetched, "exported": exported, "max_id": max_id}


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Export GeM tenders as NDJSON (read-only)")
    ap.add_argument("--after-id", type=int, default=0)
    ap.add_argument("--limit", type=int, default=2000)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    init_db()
    print(json.dumps(export(a.after_id, max(1, min(a.limit, 20000)), a.out)))
