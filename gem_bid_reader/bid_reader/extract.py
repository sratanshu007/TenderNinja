"""Read a GeM bid document (PDF) and pull out the bid conditions.

GeM bid PDFs are bilingual: each label is "<Hindi>/<English>", e.g.
"बिड समाप्ति की तारीख/समय/Bid End Date/Time  15-12-2026 15:00:00".
Copied out of the PDF, the Hindi often turns into junk characters, so matching
is done only on the English part of each label.
"""
from __future__ import annotations

import io
import re
from dataclasses import dataclass

# field -> regex for its English label
LABELS: dict[str, str] = {
    "bid_end": r"bid\s*end\s*date\s*/?\s*time",
    "bid_opening": r"bid\s*opening\s*date\s*/?\s*time",
    "bid_offer_validity": r"bid\s*offer\s*validity(?:\s*\(from\s*end\s*date\))?",
    "ministry": r"ministry\s*/\s*state\s*name",
    "department": r"department\s*name",
    "organisation": r"organi[sz]ation\s*name",
    "office": r"office\s*name",
    "total_quantity": r"total\s*quantity",
    "item_category": r"item\s*category",
    "turnover": r"minimum\s*average\s*annual\s*turnover\s*of\s*the\s*bidder(?:\s*\(for\s*\d+\s*years?\))?",
    "oem_turnover": r"oem\s*average\s*turnover(?:\s*\(last\s*\d+\s*years?\))?",
    "experience": r"years\s*of\s*past\s*experience\s*required(?:\s*for\s*same\s*/\s*similar\s*(?:service|product|category))?",
    "mse_exemption": r"mse\s*exemption\s*for\s*years\s*of\s*experience\s*and\s*turnover",
    "startup_exemption": r"startup\s*exemption\s*for\s*years\s*of\s*experience\s*and\s*turnover",
    "past_performance": r"past\s*performance",
    "estimated_value": r"estimated\s*bid\s*value",
    "emd_amount": r"emd\s*amount",
    "emd_bank": r"advisory\s*bank",
    "epbg_percent": r"epbg\s*percentage\s*\(%\)|epbg\s*percentage",
    "mse_preference": r"mse\s*purchase\s*preference",
    "mii_preference": r"mii\s*purchase\s*preference",
    "type_of_bid": r"type\s*of\s*bid",
    "evaluation_method": r"evaluation\s*method",
    "bid_to_ra": r"bid\s*to\s*ra\s*enabled",
    "contract_period": r"contract\s*period",
    "documents_required": r"document\s*required\s*from\s*seller",
    "ra_qualification_rule": r"ra\s*qualification\s*rule",
    "bid_number": r"bid\s*number",
}
LABEL_RES = {k: re.compile(v, re.I) for k, v in LABELS.items()}
ANY_LABEL = re.compile("|".join(f"(?:{v})" for v in LABELS.values()), re.I)
DATE_RE = re.compile(r"\d{2}-\d{2}-\d{4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?")
BID_NO_RE = re.compile(r"GEM/\d{4}/[BR]/\d+", re.I)
YES_NO_RE = re.compile(r"\b(yes|no)\b", re.I)


@dataclass
class Pair:
    label: str
    value: str


def _ascii(s: str) -> str:
    """Keep the readable English part; drop the junk the Hindi turns into."""
    s = re.sub(r"[^\x20-\x7E\n]", " ", s or "")
    return re.sub(r"[ \t]+", " ", s).strip()


def _clean_value(v: str) -> str:
    v = _ascii(v)
    v = re.sub(r"^[\s:/|\-–]+", "", v)
    return v.strip(" :/|")


def _has_content(v: str) -> bool:
    return bool(re.search(r"[A-Za-z0-9]", v or ""))


# ---------- reading the PDF ----------

def read_pdf(data: bytes) -> tuple[str, list[Pair]]:
    """Return (all text, label/value pairs from tables)."""
    text_parts: list[str] = []
    pairs: list[Pair] = []
    try:
        import pdfplumber

        with pdfplumber.open(io.BytesIO(data)) as pdf:
            for page in pdf.pages:
                text_parts.append(page.extract_text() or "")
                for table in page.extract_tables() or []:
                    rows = [list(r or []) for r in table]
                    skip = set()
                    for ri, row in enumerate(rows):
                        if ri in skip:
                            continue
                        full = [c or "" for c in row]
                        filled = [c for c in full if c.strip()]
                        # header row of labels (e.g. "Advisory Bank | EMD Amount") -> values in the next row
                        if len(filled) >= 2 and all(ANY_LABEL.search(_ascii(c)) for c in filled) and ri + 1 < len(rows):
                            nxt = [c or "" for c in rows[ri + 1]]
                            for ci, c in enumerate(full):
                                if c.strip() and ci < len(nxt):
                                    pairs.append(Pair(c, nxt[ci]))
                            skip.add(ri + 1)
                            continue
                        # usual GeM layout: label | value, sometimes 2 pairs per row
                        for i in range(0, len(filled) - 1, 2):
                            pairs.append(Pair(filled[i], filled[i + 1]))
    except Exception:
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(data))
        text_parts = [(p.extract_text() or "") for p in reader.pages]
    return "\n".join(text_parts), pairs


# ---------- finding values ----------

def _from_pairs(field: str, pairs: list[Pair]) -> str | None:
    rx = LABEL_RES[field]
    for p in pairs:
        if rx.search(_ascii(p.label)):
            v = _clean_value(p.value)
            if _has_content(v):
                return re.sub(r"\s*\n\s*", " ", v)
    return None


def _from_lines(field: str, lines: list[str]) -> str | None:
    rx = LABEL_RES[field]
    for i, raw in enumerate(lines):
        line = _ascii(raw)
        m = rx.search(line)
        if not m:
            continue
        rest = line[m.end():]
        nxt = ANY_LABEL.search(rest)          # two labels on one line
        if nxt:
            rest = rest[: nxt.start()]
        v = _clean_value(rest)
        if _has_content(v):
            return v
        # value on the following line(s)
        for j in range(i + 1, min(i + 4, len(lines))):
            cand = _ascii(lines[j])
            if not _has_content(cand):
                continue
            if ANY_LABEL.search(cand) and ANY_LABEL.search(cand).start() < 3:
                break
            return _clean_value(cand)
    return None


def _section(text: str, heading: str, size: int = 500) -> str:
    m = re.search(heading, _ascii(text), re.I)
    return _ascii(text)[m.end(): m.end() + size] if m else ""


# ---------- turning text into numbers ----------

def money(v: str | None) -> float | None:
    """'25 Lakh (s)' -> 2500000, '1.5 Crore' -> 15000000, 'INR 5,00,000' -> 500000."""
    if not v:
        return None
    m = re.search(r"(\d[\d,]*(?:\.\d+)?)", v)
    if not m:
        return None
    n = float(m.group(1).replace(",", ""))
    low = v.lower()
    if "crore" in low or re.search(r"\bcr\b", low):
        n *= 1e7
    elif "lakh" in low or "lac" in low:
        n *= 1e5
    return n


def first_int(v: str | None) -> int | None:
    m = re.search(r"\d+", v or "")
    return int(m.group(0)) if m else None


def yes_no(v: str | None) -> bool | None:
    m = YES_NO_RE.search(v or "")
    return None if not m else m.group(1).lower() == "yes"


def percent(v: str | None) -> float | None:
    m = re.search(r"(\d+(?:\.\d+)?)\s*%?", v or "")
    return float(m.group(1)) if m else None


CID_RE = re.compile(r"\(cid:\d+\)", re.I)
NOISE_DOC_RE = re.compile(r"do you want to show documents uploaded by bidders", re.I)


def split_documents(v: str | None) -> list[str]:
    """'Experience Criteria,Bidder Turnover,Certificate (Requested in ATC)' -> list."""
    if not v:
        return []
    parts = re.split(r",(?![^()]*\))|\*|;", v)
    out: list[str] = []
    for raw_p in parts:
        p = CID_RE.sub("", raw_p)
        p = re.sub(r"\s+", " ", p).strip(" .?/-:")
        if len(p) <= 2 or NOISE_DOC_RE.search(p) or raw_p.strip().endswith("?"):
            continue
        if p not in out:
            out.append(p)
    return out[:40]


REQUIRED_RE = re.compile(r"required[\s:/|\-]*(yes|no)\b", re.I)


def _required(section: str) -> bool | None:
    m = REQUIRED_RE.search(section or "")
    return yes_no(m.group(1)) if m else None


# ---------- main entry ----------

def extract_conditions(data: bytes) -> dict:
    if not data or not data.lstrip().startswith(b"%PDF"):
        raise ValueError("Not a PDF file")
    text, pairs = read_pdf(data)
    lines = [ln for ln in text.splitlines() if ln.strip()]
    if len(_ascii(text)) < 50:
        raise ValueError("PDF has no readable text (probably scanned) - OCR needed")

    raw: dict[str, str | None] = {}
    for field in LABELS:
        raw[field] = _from_pairs(field, pairs) or _from_lines(field, lines)

    emd_sec = _section(text, r"emd\s*detail")
    epbg_sec = _section(text, r"epbg\s*detail")
    emd_req = _required(emd_sec)
    epbg_req = _required(epbg_sec)
    emd_amount = money(raw["emd_amount"])
    if emd_req is None and emd_amount:
        emd_req = True

    bid_no = BID_NO_RE.search(_ascii(text))
    end = DATE_RE.search(raw["bid_end"] or "")
    opening = DATE_RE.search(raw["bid_opening"] or "")

    result = {
        "bid_number": bid_no.group(0).upper() if bid_no else None,
        "estimated_value": money(raw["estimated_value"]),
        "emd_required": emd_req,
        "emd_amount": emd_amount,
        "emd_advisory_bank": re.sub(r"\s+[\d,.]+$", "", raw["emd_bank"]) if raw["emd_bank"] else None,
        "epbg_required": epbg_req,
        "epbg_percent": percent(raw["epbg_percent"]),
        "turnover_required": money(raw["turnover"]),
        "turnover_text": raw["turnover"],
        "oem_turnover_required": money(raw["oem_turnover"]),
        "experience_years": first_int(raw["experience"]),
        "mse_exemption": yes_no(raw["mse_exemption"]),
        "startup_exemption": yes_no(raw["startup_exemption"]),
        "mse_preference": yes_no(raw["mse_preference"]),
        "mii_preference": yes_no(raw["mii_preference"]),
        "past_performance_percent": percent(raw["past_performance"]) if raw["past_performance"] else None,
        "bid_offer_validity_days": first_int(raw["bid_offer_validity"]),
        "bid_end": end.group(0) if end else raw["bid_end"],
        "bid_opening": opening.group(0) if opening else raw["bid_opening"],
        "ministry": raw["ministry"],
        "department": raw["department"],
        "organisation": raw["organisation"],
        "office": raw["office"],
        "item_category": raw["item_category"],
        "total_quantity": first_int(raw["total_quantity"]),
        "type_of_bid": raw["type_of_bid"],
        "evaluation_method": raw["evaluation_method"],
        "bid_to_ra": yes_no(raw["bid_to_ra"]),
        "contract_period": raw["contract_period"],
        "documents_required": raw["documents_required"],
        "documents": split_documents(raw["documents_required"]),
        "ra_qualification_rule": raw["ra_qualification_rule"],
    }
    found = [k for k, v in result.items() if v not in (None, "")]
    result["fields_found"] = len(found)
    result["raw_values"] = {k: v for k, v in raw.items() if v}
    return result
