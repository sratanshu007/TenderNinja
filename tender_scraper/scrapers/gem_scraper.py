"""GeM (Government e-Marketplace) BidPlus scraper."""
from __future__ import annotations

import json
import re
from typing import Optional

from config.settings import settings
from extraction.pdf_parser import (
    build_structured_summary,
    clean_pdf_text,
    download_and_parse_pdf,
    summarize_pdf_with_gemini,
)
from extraction.tender_parser import ParsedTender, parse_gem_doc
from scrapers.base_scraper import BaseScraper, PortalAccessBlocked, ScrapeResult


class GemScraper(BaseScraper):
    source_code = "GEM"
    base_url = "https://bidplus.gem.gov.in/all-bids"
    search_url = "https://bidplus.gem.gov.in/all-bids-data"

    def __init__(self, **kwargs) -> None:
        super().__init__(**kwargs)
        self.csrf_token: str = ""

    def init_session(self) -> None:
        """Loads /all-bids to obtain public session cookies and CSRF token."""
        res = self.request_with_retry("GET", self.base_url)
        html = res.text
        m = re.search(r'name=["\']csrf_bd_gem_nk["\'][^>]*value=["\']([^"\']+)', html, re.I) or re.search(
            r'value=["\']([^"\']+)["\'][^>]*name=["\']csrf_bd_gem_nk', html, re.I
        )
        if m:
            self.csrf_token = m.group(1)
        elif "csrf_gem_cookie" in self.client.cookies:
            self.csrf_token = self.client.cookies["csrf_gem_cookie"]
        if not self.csrf_token:
            raise RuntimeError("GeM CSRF token not found (portal markup may have changed)")

    def search_keyword(self, keyword: str, page: int = 1) -> list[ParsedTender]:
        """Queries GeM BidPlus search endpoint for a single keyword and page."""
        payload = {
            "page": page,
            "param": {"searchBid": keyword, "searchType": "fullText"},
            "filter": {
                "bidStatusType": "ongoing_bids",
                "byType": "all",
                "highBidValue": "",
                "byEndDate": {"from": "", "to": ""},
                "sort": "Bid-Start-Date-Latest",
            },
        }
        res = self.request_with_retry(
            "POST",
            self.search_url,
            data={"payload": json.dumps(payload), "csrf_bd_gem_nk": self.csrf_token},
            headers={
                "X-Requested-With": "XMLHttpRequest",
                "Referer": self.base_url,
            },
        )
        data = res.json()
        docs = data.get("response", {}).get("response", {}).get("docs", [])
        out: list[ParsedTender] = []
        for doc in docs:
            parsed = parse_gem_doc(doc, keyword=keyword)
            if parsed:
                out.append(parsed)
        return out

    def enrich_tender_pdf(self, tender: ParsedTender) -> Optional[str]:
        """Downloads public GeM bid PDF and fills eligibility/value/document fields."""
        if not tender.document_urls:
            return None
        pdf_url = tender.document_urls[0]
        res = download_and_parse_pdf(pdf_url)
        tender.estimated_value = res.est_value if res.est_value is not None else tender.estimated_value
        tender.emd_amount = res.emd if res.emd is not None else tender.emd_amount
        tender.turnover_req_lakh = res.turnover_req_lakh
        tender.experience_req_years = res.experience_req_years
        tender.mse_exemption = res.mse_exemption
        tender.startup_exemption = res.startup_exemption
        tender.mse_preference = res.mse_preference
        if res.required_documents:
            tender.required_documents = res.required_documents
        if res.text or res.pdf_bytes:
            cleaned = clean_pdf_text(res.text)
            needs_ocr = res.broken_hindi_detected or len(cleaned.strip()) < 100
            ai_summary = summarize_pdf_with_gemini(
                tender.title,
                cleaned,
                pdf_bytes=res.pdf_bytes,
                use_ocr_fallback=needs_ocr,
            )
            tender.work_description = ai_summary or build_structured_summary(res, tender.title)
        return res.content_hash

    def scrape(self, keywords: list[str] | None = None, enrich_pdfs: bool = True) -> ScrapeResult:
        result = ScrapeResult(source_portal=self.source_code)
        kw_list = keywords or list(settings.gem_keywords)
        if not self.check_robots_allowed(self.base_url):
            result.blocked_reason = "Disallowed by robots.txt"
            return result

        try:
            self.init_session()
        except PortalAccessBlocked as exc:
            result.blocked_reason = str(exc)
            result.errors.append(str(exc))
            return result
        except Exception as exc:
            result.errors.append(f"GeM init failed: {exc}")
            return result

        for kw in kw_list:
            for page in range(1, settings.gem_pages_per_keyword + 1):
                try:
                    rows = self.search_keyword(kw, page=page)
                    result.tenders.extend(rows)
                    if len(rows) < 10:
                        break
                except PortalAccessBlocked as exc:
                    result.blocked_reason = str(exc)
                    result.errors.append(str(exc))
                    return result
                except Exception as exc:
                    result.errors.append(f"GeM '{kw}' p{page}: {exc}")
                    break

        if enrich_pdfs:
            for tender in result.tenders:
                try:
                    self.enrich_tender_pdf(tender)
                except ValueError:
                    # GeM RA / non-PDF links ko error count me mat gino
                    continue
                except Exception as exc:
                    result.errors.append(f"GeM PDF {tender.tender_id}: {exc}")

        return result
