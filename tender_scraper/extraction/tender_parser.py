"""HTML, JSON, date, and currency parsers for Indian government tender portals."""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from bs4 import BeautifulSoup

IST = timezone(timedelta(hours=5, minutes=30))
MONTHS = {
    "jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
    "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12,
}


@dataclass
class ParsedTender:
    tender_id: str
    source_portal: str
    title: str
    notice_url: str
    department: Optional[str] = None
    organization: Optional[str] = None
    ministry: Optional[str] = None
    category: Optional[str] = None
    state: Optional[str] = None
    city: Optional[str] = None
    publishing_date: Optional[datetime] = None
    bid_start_date: Optional[datetime] = None
    bid_closing_date: Optional[datetime] = None
    technical_open_date: Optional[datetime] = None
    estimated_value: Optional[float] = None
    emd_amount: Optional[float] = None
    tender_fee: Optional[float] = None
    turnover_req_lakh: Optional[float] = None
    experience_req_years: Optional[float] = None
    mse_exemption: Optional[bool] = None
    startup_exemption: Optional[bool] = None
    mse_preference: Optional[bool] = None
    quantity: Optional[str] = None
    work_description: Optional[str] = None
    eligibility_criteria: Optional[str] = None
    required_documents: list[str] = field(default_factory=list)
    document_urls: list[str] = field(default_factory=list)
    keywords_hit: list[str] = field(default_factory=list)
    raw_payload: dict[str, Any] = field(default_factory=dict)


def _first_str(val: Any) -> Optional[str]:
    if val is None:
        return None
    if isinstance(val, list):
        val = val[0] if val else None
    if val is None:
        return None
    s = str(val).strip()
    return s or None


def parse_nic_date(raw: Optional[str]) -> Optional[datetime]:
    """Parses NIC GePNIC dates like '05-Dec-2026 05:00 PM' (IST) -> UTC datetime."""
    if not raw:
        return None
    m = re.match(
        r"^\s*(\d{1,2})-([A-Za-z]{3})-(\d{4})(?:\s+(\d{1,2}):(\d{2})\s*(AM|PM)?)?",
        str(raw).strip(),
        re.IGNORECASE,
    )
    if not m:
        return None
    day, mon_s, year = int(m.group(1)), m.group(2).lower(), int(m.group(3))
    month = MONTHS.get(mon_s)
    if not month:
        return None
    hour = int(m.group(4)) if m.group(4) else 23
    minute = int(m.group(5)) if m.group(5) else 59
    ampm = (m.group(6) or "").upper()
    if ampm == "PM" and hour < 12:
        hour += 12
    elif ampm == "AM" and hour == 12:
        hour = 0
    try:
        dt_ist = datetime(year, month, day, hour, minute, tzinfo=IST)
        return dt_ist.astimezone(timezone.utc)
    except ValueError:
        return None


def parse_iso_date(raw: Optional[str]) -> Optional[datetime]:
    """Parses ISO-8601 or common date strings into UTC datetime."""
    if not raw:
        return None
    s = str(raw).strip()
    if not s:
        return None
    nic = parse_nic_date(s)
    if nic:
        return nic
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=IST)
        return dt.astimezone(timezone.utc)
    except ValueError:
        return None


def parse_money(raw: Optional[str]) -> Optional[float]:
    """Extracts numeric INR amount from strings like '₹ 8,50,000' or '12.5 Lakh'."""
    if not raw:
        return None
    s = str(raw).strip()
    m = re.search(r"([\d,]+(?:\.\d+)?)", s)
    if not m:
        return None
    try:
        val = float(m.group(1).replace(",", ""))
    except ValueError:
        return None
    if re.search(r"\bcrore\b", s, re.IGNORECASE):
        return val * 1e7
    if re.search(r"\blakh\b", s, re.IGNORECASE):
        return val * 1e5
    return val


def parse_gem_doc(doc: dict[str, Any], keyword: Optional[str] = None) -> Optional[ParsedTender]:
    """Parses a single GeM BidPlus search JSON document."""
    bid_no = _first_str(doc.get("b_bid_number"))
    if not bid_no:
        return None
    bid_id = _first_str(doc.get("b_id"))
    url = f"https://bidplus.gem.gov.in/showbidDocument/{bid_id}" if bid_id else "https://bidplus.gem.gov.in/all-bids"
    title = _first_str(doc.get("b_category_name")) or bid_no

    return ParsedTender(
        tender_id=bid_no,
        source_portal="GEM",
        title=title,
        notice_url=url,
        ministry=_first_str(doc.get("ba_official_details_minName")),
        department=_first_str(doc.get("ba_official_details_deptName")),
        organization=_first_str(doc.get("ba_official_details_orgName")),
        category=_first_str(doc.get("b_category_name")),
        state=_first_str(doc.get("b_state")),
        city=_first_str(doc.get("b_city")),
        publishing_date=parse_iso_date(_first_str(doc.get("final_start_date_sort"))),
        bid_start_date=parse_iso_date(_first_str(doc.get("final_start_date_sort"))),
        bid_closing_date=parse_iso_date(_first_str(doc.get("final_end_date_sort"))),
        quantity=_first_str(doc.get("b_total_quantity")),
        document_urls=[url] if bid_id else [],
        keywords_hit=[keyword.strip().lower()] if keyword and keyword.strip() else [],
        raw_payload={"b_id": bid_id, "doc": doc},
    )


def parse_up_listing_html(html: str, base_url: str = "https://etender.up.nic.in") -> list[ParsedTender]:
    """Parses UP e-Tender (NIC GePNIC) FrontEndLatestActiveTenders HTML table."""
    soup = BeautifulSoup(html, "lxml")
    out: list[ParsedTender] = []
    seen: set[str] = set()

    for tr in soup.find_all("tr"):
        tds = tr.find_all("td")
        if len(tds) < 6:
            continue
        texts = [re.sub(r"\s+", " ", td.get_text(" ", strip=True)).strip() for td in tds]
        if not re.match(r"^\d+\.?$", texts[0]):
            continue

        brackets = [b.strip() for b in re.findall(r"\[([^\]]+)\]", texts[4]) if b.strip()]
        tid = next(
            (b for b in brackets if re.match(r"^\d{4}_[A-Za-z0-9]+_\d+_\d+$", b)),
            brackets[-1] if brackets else texts[4][:60],
        )
        if not tid or tid in seen:
            continue
        seen.add(tid)

        link_el = tds[4].find("a", href=True)
        notice_url = f"{base_url}/nicgep/app"
        if link_el:
            href = str(link_el["href"]).strip()
            if href.startswith("http"):
                notice_url = href
            elif href.startswith("/"):
                notice_url = f"{base_url}{href}"

        org = texts[5].replace("||", " / ").strip() if len(texts) > 5 else None
        out.append(
            ParsedTender(
                tender_id=tid,
                source_portal="UP",
                title=brackets[0] if brackets else texts[4],
                notice_url=notice_url,
                organization=org,
                state="Uttar Pradesh",
                publishing_date=parse_nic_date(texts[1]),
                bid_start_date=parse_nic_date(texts[1]),
                bid_closing_date=parse_nic_date(texts[2]),
                technical_open_date=parse_nic_date(texts[3]) if len(texts) > 3 else None,
            )
        )
    return out


def parse_up_detail_html(html: str, base: ParsedTender) -> ParsedTender:
    """Enriches a UP e-Tender record from its detail page HTML."""
    soup = BeautifulSoup(html, "lxml")
    kv: dict[str, str] = {}
    for tr in soup.find_all("tr"):
        cells = [re.sub(r"\s+", " ", c.get_text(" ", strip=True)).strip() for c in tr.find_all(["td", "th"])]
        for i in range(0, len(cells) - 1, 2):
            k = cells[i].lower().rstrip(":")
            v = cells[i + 1]
            if k and v and v not in ("NA", "-", "--"):
                kv[k] = v

    def grab(*keys: str) -> Optional[str]:
        for k in keys:
            for kv_k, kv_v in kv.items():
                if k in kv_k:
                    return kv_v
        return None

    base.department = grab("organisation chain", "department") or base.department
    base.category = grab("tender category", "product category") or base.category
    base.city = grab("location", "city", "district") or base.city
    base.work_description = grab("work description", "title") or base.work_description
    base.estimated_value = parse_money(grab("tender value")) or base.estimated_value
    base.emd_amount = parse_money(grab("emd amount")) or base.emd_amount
    base.tender_fee = parse_money(grab("tender fee")) or base.tender_fee
    base.technical_open_date = parse_nic_date(grab("bid opening date")) or base.technical_open_date

    for a in soup.find_all("a", href=True):
        href = str(a["href"]).strip()
        if ".pdf" in href.lower() or "download" in href.lower():
            if href.startswith("/"):
                href = f"https://etender.up.nic.in{href}"
            if href.startswith("http") and href not in base.document_urls:
                base.document_urls.append(href)
    return base
