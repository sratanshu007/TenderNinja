import logging
import random
import time
from pathlib import Path
from urllib.parse import urljoin, urlparse

from app.config import settings

log = logging.getLogger(__name__)


def polite_delay():
    time.sleep(random.uniform(settings.request_delay_min, settings.request_delay_max))


def retry(operation, label="operation", max_retries=None):
    """Run operation with exponential backoff.

    FIX: earlier version did not accept ``max_retries`` but gem.py passed it,
    so every GeM keyword search crashed with TypeError and was skipped.
    """
    attempts = max(1, int(max_retries if max_retries is not None else settings.max_retries))
    last = None
    for attempt in range(attempts):
        try:
            return operation()
        except Exception as exc:
            last = exc
            wait = settings.retry_base_seconds * (2 ** attempt) + random.random()
            log.warning("%s failed (%s/%s): %s; retry in %.1fs", label, attempt + 1, attempts, exc, wait)
            if attempt + 1 < attempts:
                time.sleep(wait)
    raise last


def safe_url(base, href):
    if not href:
        return None
    url = urljoin(base, href.strip())
    p = urlparse(url)
    return url if p.scheme in ("http", "https") else None


def browser_context_kwargs():
    """Only override the user agent when one is configured.

    A bot-style UA ("compatible; ...Collector") is often refused by the portals'
    firewalls, so the default is Chromium's own UA.
    """
    kwargs = {"accept_downloads": True, "viewport": {"width": 1366, "height": 900}, "locale": "en-IN"}
    if settings.browser_channel.strip():
        kwargs["channel"] = settings.browser_channel.strip()
    if settings.user_agent.strip():
        kwargs["user_agent"] = settings.user_agent.strip()
    return kwargs


def dump_debug(page, name: str):
    """Save HTML + screenshot when a page gives zero records, so the cause can be seen."""
    if not settings.debug_dump_dir:
        return None
    try:
        d = Path(settings.debug_dump_dir)
        d.mkdir(parents=True, exist_ok=True)
        stamp = time.strftime("%Y%m%d-%H%M%S")
        base = d / f"{name}-{stamp}"
        base.with_suffix(".html").write_text(page.content(), encoding="utf-8")
        page.screenshot(path=str(base.with_suffix(".png")), full_page=True)
        log.warning("Zero records on %s - saved debug snapshot to %s.(html|png)", page.url, base)
        return str(base)
    except Exception as exc:
        log.debug("debug dump failed: %s", exc)
        return None
