"""Download a GeM bid document PDF (e.g. https://bidplus.gem.gov.in/showbidDocument/10230065)."""
from __future__ import annotations

import logging
import os

import requests

log = logging.getLogger(__name__)
UA = os.getenv(
    "READER_USER_AGENT",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
)
ALLOWED_HOSTS = tuple(h.strip() for h in os.getenv("READER_ALLOWED_HOSTS", "bidplus.gem.gov.in,gem.gov.in").split(",") if h.strip())


def _check_url(url: str):
    from urllib.parse import urlparse

    p = urlparse(url)
    host = (p.hostname or "").lower()
    if p.scheme != "https" or not any(host == h or host.endswith("." + h) for h in ALLOWED_HOSTS):
        raise ValueError(f"URL not allowed: {url} (allowed hosts: {', '.join(ALLOWED_HOSTS)})")


def download_pdf(url: str, timeout: int = 12) -> bytes:
    _check_url(url)
    data = _with_requests(url, timeout)
    if data and data.lstrip().startswith(b"%PDF"):
        return data
    log.info("Plain download did not return a PDF, trying with a browser session")
    data = _with_browser(url, timeout)
    if data and data.lstrip().startswith(b"%PDF"):
        return data
    raise RuntimeError("GeM did not return a PDF for this link (blocked, removed, or needs a login)")


def _proxy_url() -> str:
    return (os.getenv("GEM_PROXY_URL") or os.getenv("HTTPS_PROXY") or os.getenv("HTTP_PROXY") or "").strip()


def _with_requests(url, timeout):
    try:
        s = requests.Session()
        proxy = _proxy_url()
        if proxy:
            s.proxies.update({"http": proxy, "https": proxy})
        s.headers.update({"User-Agent": UA, "Accept": "application/pdf,*/*"})
        s.get("https://bidplus.gem.gov.in/all-bids", timeout=timeout)  # picks up session cookies
        r = s.get(url, timeout=timeout, allow_redirects=True)
        if r.status_code == 200:
            return r.content
        log.warning("GeM returned HTTP %s for %s", r.status_code, url)
    except requests.RequestException as exc:
        log.warning("Download failed: %s", exc)
    return None


def _with_browser(url, timeout):
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        return None
    channel = os.getenv("BROWSER_CHANNEL") or None
    proxy = _proxy_url()
    launch_opts = {"headless": True, "channel": channel}
    if proxy:
        launch_opts["proxy"] = {"server": proxy}
    with sync_playwright() as p:
        browser = p.chromium.launch(**launch_opts)
        try:
            ctx = browser.new_context(accept_downloads=True)
            page = ctx.new_page()
            page.goto("https://bidplus.gem.gov.in/all-bids", wait_until="domcontentloaded", timeout=timeout * 1000)
            resp = ctx.request.get(url, timeout=timeout * 1000)
            return resp.body() if resp.ok else None
        finally:
            browser.close()
