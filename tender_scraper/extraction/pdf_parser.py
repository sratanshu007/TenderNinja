"""PDF download, text extraction, and tender condition parsing."""
from __future__ import annotations

import hashlib
import io
import re
from dataclasses import dataclass, field
from typing import Optional

import httpx
from pypdf import PdfReader

from config.settings import settings


@dataclass
class PdfExtractionResult:
    url: str
    content_hash: str
    text: str
    est_value: Optional[float] = None
    emd: Optional[float] = None
    turnover_req_lakh: Optional[float] = None
    experience_req_years: Optional[float] = None
    mse_exemption: Optional[bool] = None
    startup_exemption: Optional[bool] = None
    mse_preference: Optional[bool] = None
    required_documents: list[str] = field(default_factory=list)


def extract_text_from_pdf_bytes(pdf_bytes: bytes) -> tuple[str, str]:
    """Extracts plain text and SHA-256 hash from raw PDF bytes."""
    digest = hashlib.sha256(pdf_bytes).hexdigest()
    reader = PdfReader(io.BytesIO(pdf_bytes))
    pages: list[str] = []
    for page in reader.pages:
        txt = page.extract_text() or ""
        if txt.strip():
            pages.append(txt)
    return "\n".join(pages), digest


def _grab(text: str, pattern: str) -> Optional[str]:
    m = re.search(pattern, text, re.IGNORECASE)
    return m.group(1).strip() if m else None


def _money(val: Optional[str]) -> Optional[float]:
    if not val:
        return None
    try:
        return float(val.replace(",", ""))
    except ValueError:
        return None


def _lakhs(val: Optional[str]) -> Optional[float]:
    if not val:
        return None
    m = re.search(r"([\d,.]+)", val)
    if not m:
        return None
    try:
        n = float(m.group(1).replace(",", ""))
    except ValueError:
        return None
    return n * 100 if re.search(r"crore", val, re.IGNORECASE) else n


def _yes_no(text: str, label: str) -> Optional[bool]:
    v = _grab(text, rf"{label}[\s\S]{{0,200}}?\b(Yes|No)\b")
    if v is None:
        return None
    return v.lower() == "yes"


def parse_gem_pdf_text(text: str, url: str = "", content_hash: str = "") -> PdfExtractionResult:
    """Extracts structured GeM bid conditions from PDF text. Missing fields stay None."""
    clean = (text or "").replace("\r", "")
    exp_s = _grab(clean, r"Years\s+of\s+Past\s+Experience[\s\S]{0,160}?(\d+)\s*Year")
    docs_raw = _grab(clean, r"Document\s+required\s+from\s+seller[:\s]*([^\n]+)")
    docs = [d.strip() for d in docs_raw.split(",") if d.strip()] if docs_raw else []

    return PdfExtractionResult(
        url=url,
        content_hash=content_hash,
        text=clean,
        est_value=_money(_grab(clean, r"Estimated\s+Bid\s+Value[\s\S]{0,120}?([\d,]+(?:\.\d+)?)")),
        emd=_money(_grab(clean, r"EMD\s+Amount[\s\S]{0,80}?([\d,]+(?:\.\d+)?)")),
        turnover_req_lakh=_lakhs(
            _grab(clean, r"Minimum\s+Average\s+Annual\s+Turnover[\s\S]{0,200}?(\d[\d,.]*\s*(?:Lakh|Crore))")
        ),
        experience_req_years=float(exp_s) if exp_s else None,
        mse_exemption=_yes_no(clean, r"MSE\s+Exemption"),
        startup_exemption=_yes_no(clean, r"Startup\s+Exemption"),
        mse_preference=_yes_no(clean, r"MSE\s+Purchase\s+Preference"),
        required_documents=docs,
    )


def download_and_parse_pdf(url: str, timeout: float | None = None) -> PdfExtractionResult:
    """Downloads a publicly accessible PDF (no auth/CAPTCHA bypass) and extracts text & fields."""
    with httpx.Client(
        timeout=timeout or settings.request_timeout,
        follow_redirects=True,
        headers={"User-Agent": settings.user_agent},
    ) as client:
        res = client.get(url)
        res.raise_for_status()
        content = res.content
        if len(content) > settings.max_pdf_bytes:
            raise ValueError(f"PDF exceeds max size ({len(content)} bytes)")
        ctype = res.headers.get("content-type", "").lower()
        if "pdf" not in ctype and not content.startswith(b"%PDF"):
            raise ValueError(f"URL did not return a PDF (content-type={ctype})")
    text, digest = extract_text_from_pdf_bytes(content)
    return parse_gem_pdf_text(text, url=url, content_hash=digest)
