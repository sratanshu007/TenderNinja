import re
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
from dateutil import parser as date_parser

IST = ZoneInfo("Asia/Kolkata")

ALIASES = {
 "tender_id": ["tender id", "bid number", "bid no", "nit no", "nit number", "reference no", "tender reference"],
 "title": ["title", "bid title", "work description", "name of work", "item name", "tender description"],
 "ministry": ["ministry", "ministry name", "ministry/state"],
 "department": ["department", "organisation chain", "organisation name", "organisation", "organization", "procuring entity", "buyer"],
 "location": ["location", "delivery location", "work location", "place of work"],
 "category": ["category", "item category", "product category", "tender type"],
 "estimated_value_raw": ["estimated value", "tender value", "bid value", "value"],
 "emd": ["emd", "earnest money deposit"],
 "published_date": ["published date", "e-published date", "epublished date", "bid published date", "publication date", "nit publish date", "start date", "bid start date"],
 "closing_date": ["closing date", "bid submission closing date", "bid end date", "submission end date", "end date", "last date", "due date"],
 "opening_date": ["opening date", "tender opening date", "bid opening date", "technical bid opening"],
 "status": ["status", "bid status", "tender status"],
}

def clean_text(value):
    if value is None: return None
    value = re.sub(r"\s+", " ", str(value)).strip()
    return value or None

ISO_RE = re.compile(r"^\d{4}-\d{2}-\d{2}")

def parse_datetime(value):
    if not value: return None
    text = str(value).strip()
    # FIX: ISO dates (2026-12-05) must not go through dayfirst=True,
    # otherwise 5 Dec becomes 12 May.
    if ISO_RE.match(text):
        try:
            dt = datetime.fromisoformat(text.replace("Z", "+00:00") if text.endswith("Z") else text)
            if dt.tzinfo is None: dt = dt.replace(tzinfo=IST)
            return dt.astimezone(timezone.utc)
        except ValueError:
            pass
    try:
        dt = date_parser.parse(str(value), dayfirst=True, fuzzy=True)
        if dt.tzinfo is None: dt = dt.replace(tzinfo=IST)
        return dt.astimezone(timezone.utc)
    except (ValueError, TypeError, OverflowError): return None

def parse_number(value):
    if value is None: return None
    text = re.sub(r"[^0-9.]", "", str(value).replace(",", ""))
    try: return float(text) if text else None
    except ValueError: return None

def normalize_status(value, closing_date=None):
    s = (value or "").lower()
    if any(x in s for x in ["corrigendum", "amendment"]): return "Corrigendum"
    if any(x in s for x in ["closed", "expired", "completed"]): return "Closed"
    if any(x in s for x in ["archive"]): return "Archived"
    if closing_date is not None and closing_date < datetime.now(timezone.utc):
        return "Closed"
    return "Active"

def map_fields(raw: dict, portal: str, detail_url=None, attachments=None):
    lowered = {re.sub(r"[^a-z0-9]", "", str(k).lower()): v for k,v in raw.items()}
    out = {}
    for field, aliases in ALIASES.items():
        for alias in aliases:
            key = re.sub(r"[^a-z0-9]", "", alias)
            if key in lowered and clean_text(lowered[key]):
                out[field] = clean_text(lowered[key]); break
    out["portal"] = portal
    out["tender_id"] = out.get("tender_id") or clean_text(raw.get("tender_id") or raw.get("id") or raw.get("reference"))
    out["title"] = out.get("title") or clean_text(raw.get("title") or raw.get("name"))
    for field in ("published_date", "closing_date", "opening_date"): out[field] = parse_datetime(out.get(field))
    out["estimated_value"] = parse_number(out.get("estimated_value_raw"))
    out["quantity"] = parse_number(raw.get("quantity"))
    out["status"] = normalize_status(out.get("status"), out.get("closing_date"))
    out["detail_url"] = detail_url or raw.get("detail_url") or raw.get("url")
    out["attachment_urls"] = list(dict.fromkeys(attachments or raw.get("attachment_urls") or []))
    out["raw_data"] = {str(k): str(v)[:5000] for k,v in raw.items()}
    return out
