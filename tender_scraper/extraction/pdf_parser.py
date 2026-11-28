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


def clean_pdf_text(text: str) -> str:
    """GeM PDF ke broken Devanagari control chars aur duplicate Hindi prefixes saaf karta hai."""
    no_ctrl = re.sub(r"[\x00-\x08\x0b-\x1f\x7f]+", " ", text or "")
    cleaned_lines: list[str] = []
    for raw_line in no_ctrl.splitlines():
        line = re.sub(r"\s+", " ", raw_line).strip()
        if not line:
            continue
        # Bilingual GeM headings me "/" se pehle wala broken Hindi hissa hatao
        if "/" in line and re.search(r"[\u0900-\u097F]", line.split("/", 1)[0]):
            after = line.split("/", 1)[1].lstrip("/ ").strip()
            if after and re.search(r"[A-Za-z0-9]", after):
                line = after
        # Agar poori line sirf broken Devanagari + symbols hai (bina English/number ke), skip karo
        if re.search(r"[\u0900-\u097F]", line) and not re.search(r"[A-Za-z]{2,}", line):
            continue
        cleaned_lines.append(line)
    return "\n".join(cleaned_lines)


def build_structured_summary(res: PdfExtractionResult, title: str = "") -> str:
    """Gemini key na hone par bhi parsed PDF fields se saaf bullet summary banata hai."""
    lines: list[str] = []
    if title:
        lines.append(f"• Item: {title.strip()}")
    if res.est_value is not None:
        lines.append(f"• Estimated Value: ₹{res.est_value:,.0f}")
    if res.emd is not None:
        lines.append(f"• EMD Amount: ₹{res.emd:,.0f}")
    if res.turnover_req_lakh is not None:
        lines.append(f"• Min Annual Turnover: ₹{res.turnover_req_lakh:g} Lakh")
    if res.experience_req_years is not None:
        lines.append(f"• Past Experience Required: {res.experience_req_years:g} Year(s)")
    if res.mse_exemption is not None:
        lines.append(f"• MSE Exemption: {'Yes' if res.mse_exemption else 'No'}")
    if res.startup_exemption is not None:
        lines.append(f"• Startup Exemption: {'Yes' if res.startup_exemption else 'No'}")
    if res.mse_preference is not None:
        lines.append(f"• MSE Purchase Preference: {'Yes' if res.mse_preference else 'No'}")
    if res.required_documents:
        lines.append(f"• Required Documents: {', '.join(res.required_documents[:8])}")
    if len(lines) <= 1 and res.text:
        snippet = " ".join(clean_pdf_text(res.text).splitlines()[:8])
        if snippet:
            lines.append(snippet[:600])
    return "\n".join(lines)


def summarize_pdf_with_gemini(title: str, clean_text: str) -> Optional[str]:
    """Google Gemini se PDF ki saaf structured summary (bullet points) banwata hai."""
    if not settings.gemini_api_key or not clean_text.strip():
        return None
    prompt = (
        "Summarize this Indian government GeM tender PDF into 5-7 crisp bullet points covering: "
        "Scope/Item, Quantity, Estimated Value/EMD, Min Turnover & Experience, MSE/Startup Relaxation, "
        "and Key Required Documents. Keep it concise, accurate, and plain text (no markdown bold).\n\n"
        f"Title: {title}\n\nPDF Extract:\n{clean_text[:9000]}"
    )
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{settings.gemini_model}:generateContent?key={settings.gemini_api_key}"
    )
    try:
        with httpx.Client(timeout=25.0) as client:
            res = client.post(
                url,
                json={
                    "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                    "generationConfig": {"temperature": 0.2, "maxOutputTokens": 600},
                },
            )
            res.raise_for_status()
            data = res.json()
            text = (
                data.get("candidates", [{}])[0]
                .get("content", {})
                .get("parts", [{}])[0]
                .get("text", "")
                .strip()
            )
            return text or None
    except Exception:
        return None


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
