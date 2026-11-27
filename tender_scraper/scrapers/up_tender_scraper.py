"""Uttar Pradesh e-Tender (NIC GePNIC) scraper."""
from __future__ import annotations

from extraction.tender_parser import parse_up_detail_html, parse_up_listing_html
from scrapers.base_scraper import BaseScraper, PortalAccessBlocked, ScrapeResult


class UpTenderScraper(BaseScraper):
    source_code = "UP"
    base_url = "https://etender.up.nic.in/nicgep/app?page=FrontEndLatestActiveTenders&service=page"

    def scrape(self, keywords: list[str] | None = None, enrich_pdfs: bool = True) -> ScrapeResult:
        result = ScrapeResult(source_portal=self.source_code)
        if not self.check_robots_allowed(self.base_url):
            result.blocked_reason = "Disallowed by robots.txt"
            return result

        try:
            res = self.request_with_retry("GET", self.base_url)
            tenders = parse_up_listing_html(res.text)
        except PortalAccessBlocked as exc:
            result.blocked_reason = str(exc)
            result.errors.append(str(exc))
            return result
        except Exception as exc:
            result.errors.append(f"UP listing failed: {exc}")
            return result

        for tender in tenders:
            if tender.notice_url and tender.notice_url != "https://etender.up.nic.in/nicgep/app":
                try:
                    detail_res = self.request_with_retry("GET", tender.notice_url)
                    parse_up_detail_html(detail_res.text, tender)
                except PortalAccessBlocked as exc:
                    self.log.info("UP detail page gated for %s: %s", tender.tender_id, exc)
                    break
                except Exception as exc:
                    result.errors.append(f"UP detail {tender.tender_id}: {exc}")

        if keywords:
            kw_low = [k.strip().lower() for k in keywords if k.strip()]
            for t in tenders:
                hay = f"{t.title} {t.organization or ''} {t.department or ''}".lower()
                t.keywords_hit = [k for k in kw_low if k in hay]

        result.tenders = tenders
        return result
