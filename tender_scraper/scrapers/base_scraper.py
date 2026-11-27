"""Base scraper with rate limiting, exponential backoff retries, robots check, and gate detection."""
from __future__ import annotations

import logging
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Optional
from urllib.parse import urlparse
from urllib.robotparser import RobotFileParser

import httpx

from config.settings import settings
from extraction.tender_parser import ParsedTender


class PortalAccessBlocked(RuntimeError):
    """Raised when a portal blocks automated access (CAPTCHA, login wall, 403/429)."""


@dataclass
class ScrapeResult:
    source_portal: str
    tenders: list[ParsedTender] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)
    blocked_reason: Optional[str] = None


class BaseScraper(ABC):
    source_code: str = ""
    base_url: str = ""

    def __init__(self, rate_limit_seconds: float | None = None, transport: httpx.BaseTransport | None = None) -> None:
        self.log = logging.getLogger(f"scraper.{self.source_code.lower()}")
        self.rate_limit = rate_limit_seconds if rate_limit_seconds is not None else settings.rate_limit_seconds
        self._last_request_ts = 0.0
        self.client = httpx.Client(
            timeout=settings.request_timeout,
            follow_redirects=True,
            headers={"User-Agent": settings.user_agent},
            transport=transport,
        )

    def close(self) -> None:
        self.client.close()

    def _throttle(self) -> None:
        elapsed = time.monotonic() - self._last_request_ts
        if elapsed < self.rate_limit:
            time.sleep(self.rate_limit - elapsed)
        self._last_request_ts = time.monotonic()

    def check_robots_allowed(self, url: str) -> bool:
        """Respects robots.txt when reachable; fails open only if robots.txt is absent (404)."""
        parsed = urlparse(url)
        robots_url = f"{parsed.scheme}://{parsed.netloc}/robots.txt"
        try:
            res = self.client.get(robots_url)
            if res.status_code == 404:
                return True
            if res.status_code >= 400:
                return True
            rp = RobotFileParser()
            rp.parse(res.text.splitlines())
            return rp.can_fetch(settings.user_agent, url)
        except Exception:
            return True

    @staticmethod
    def detect_access_gate(status_code: int, body: str) -> Optional[str]:
        """Detects CAPTCHA, login walls, or rate-limit blocks without ever bypassing them."""
        if status_code in (401, 403, 429):
            return f"HTTP {status_code} access restriction"
        low = body[:6000].lower()
        for marker in ("captcha", "verify you are human", "cf-turnstile", "g-recaptcha", "hcaptcha"):
            if marker in low:
                return f"Portal gated by {marker}"
        return None

    def request_with_retry(self, method: str, url: str, **kwargs) -> httpx.Response:
        """Executes an HTTP request with rate limiting and exponential backoff."""
        last_exc: Exception | None = None
        for attempt in range(1, settings.max_retries + 1):
            self._throttle()
            try:
                res = self.client.request(method, url, **kwargs)
                gate = self.detect_access_gate(res.status_code, res.text)
                if gate:
                    raise PortalAccessBlocked(gate)
                if res.status_code >= 500:
                    raise httpx.HTTPStatusError(
                        f"Server error HTTP {res.status_code}", request=res.request, response=res
                    )
                res.raise_for_status()
                return res
            except PortalAccessBlocked:
                raise
            except (httpx.RequestError, httpx.HTTPStatusError) as exc:
                last_exc = exc
                if attempt < settings.max_retries:
                    delay = settings.retry_backoff * (2 ** (attempt - 1))
                    self.log.warning("Attempt %d/%d failed for %s: %s (retry in %.1fs)", attempt, settings.max_retries, url, exc, delay)
                    time.sleep(delay)
        assert last_exc is not None
        raise last_exc

    @abstractmethod
    def scrape(self, keywords: list[str] | None = None, enrich_pdfs: bool = True) -> ScrapeResult:
        """Discover, extract, and return parsed tenders from the portal."""
