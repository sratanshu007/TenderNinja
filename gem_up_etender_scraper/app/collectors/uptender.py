import logging
import re
import time
from urllib.parse import urljoin

from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright

from app.config import settings
from app.collectors.common import browser_context_kwargs, dump_debug, polite_delay, retry

log = logging.getLogger(__name__)

# NIC GePNIC tender id, e.g. 2026_UPPWD_123456_1
NIC_ID_RE = re.compile(r"\b(\d{4}_[A-Za-z0-9]+_\d+_\d+)\b")
UP_ID_RE = re.compile(r"\b(\d{4}_[A-Z0-9_]+_\d+_\d+|[A-Z0-9][A-Z0-9/_-]{5,})\b")
BRACKET_RE = re.compile(r"\[([^\[\]]*)\]")

# Public lists on GePNIC that open without CAPTCHA
LIST_PAGES = (
    "/nicgep/app?page=FrontEndLatestActiveTenders&service=page",
    "/nicgep/app?page=FrontEndTendersByOrganisation&service=page",
)
LIST_LINK_TEXTS = ("Latest Active Tenders", "Active Tenders", "Latest Tenders", "More...")
NEXT_SELECTORS = '#linkFwd, a:has-text("Next >"), a:has-text("Next"), a[title*="Next"], input[value*="Next"]'
CAPTCHA_SELECTORS = "#captchaImage, img[src*='captcha' i], input[name*='captcha' i]"


def extract_up_tender_id(cell_text: str | None) -> str | None:
    if not cell_text:
        return None
    m = NIC_ID_RE.search(str(cell_text))
    if m:
        return m.group(1)
    parts = [p.strip() for p in re.split(r"[/|\n\[\]]+", str(cell_text)) if p.strip()]
    for part in reversed(parts):
        m = UP_ID_RE.search(part)
        if m:
            tid = m.group(1).strip()
            if len(tid) <= 255:
                return tid
    return None


def split_title_cell(text: str) -> dict:
    """GePNIC cell looks like: '[Construction of CC road...] [12/EE/2026-27] [2026_UPPWD_123456_1]'."""
    parts = [p.strip() for p in BRACKET_RE.findall(text or "") if p.strip()]
    out = {}
    tid = extract_up_tender_id(text)
    if tid:
        out["tender_id"] = tid
    rest = [p for p in parts if p != tid]
    if rest:
        out["title"] = rest[0]
    if len(rest) > 1:
        out["reference no"] = rest[1]
    if "title" not in out:
        clean = NIC_ID_RE.sub("", text or "").strip(" /[]")
        if clean:
            out["title"] = clean
    return out


def _direct_rows(table):
    rows = []
    for child in table.find_all(["tr", "thead", "tbody", "tfoot"], recursive=False):
        if child.name == "tr":
            rows.append(child)
        else:
            rows.extend(child.find_all("tr", recursive=False))
    return rows


def _cells(row):
    return row.find_all(["td", "th"], recursive=False)


def matches_keywords(rec: dict, keywords) -> bool:
    if not keywords:
        return True
    hay = " ".join(str(v) for k, v in rec.items() if k != "attachment_urls").lower()
    return any(k.lower() in hay for k in keywords)


class UPTenderCollector:
    """NIC eProcurement (etender.up.nic.in) collector.

    Reads the public "Latest Active Tenders" list (no CAPTCHA needed), follows
    Next pages, and filters by keyword locally. CAPTCHA is never bypassed: if one
    appears, the operator solves it in the visible browser and the run continues.
    """

    def __init__(self, headless=None):
        self.headless = settings.headless if headless is None else headless
        self.skipped_rows = 0
        self.run_errors: list[str] = []

    def collect(self, keywords=None, max_pages=10, captcha_wait_seconds=None, on_page=None):
        wait_limit = settings.captcha_wait_seconds if captcha_wait_seconds is None else captcha_wait_seconds
        records = []
        self.skipped_rows = 0
        self.run_errors = []
        base = settings.up_etender_base_url.rstrip("/")
        with sync_playwright() as p:
            context = p.chromium.launch_persistent_context(
                settings.browser_profile_dir + "/up-etender", headless=self.headless, **browser_context_kwargs()
            )
            page = context.new_page()
            if not self._open_list(page, base, wait_limit):
                dump_debug(page, "up-no-tender-list")
                context.close()
                raise RuntimeError(
                    "UP eTender tender list not found. Open the debug snapshot to see what the portal showed."
                )

            seen_first = None
            for page_no in range(max_pages):
                self._wait_for_captcha(page, wait_limit)
                rows = self._parse_html(page.content())
                first = rows[0]["tender_id"] if rows else None
                if first and first == seen_first:
                    log.info("UP page did not change after Next - stopping")
                    break
                seen_first = first
                if not rows:
                    dump_debug(page, f"up-empty-page{page_no + 1}")
                    break
                for r in rows:
                    r["_list_url"] = page.url
                records.extend(rows)
                log.info("UP eTender page %s: %s rows (%s total)", page_no + 1, len(rows), len(records))
                if on_page:
                    on_page(page_no + 1)
                if page_no + 1 >= max_pages:
                    break
                next_link = page.locator(NEXT_SELECTORS).first
                if not next_link.count() or not next_link.is_visible():
                    break
                polite_delay()
                next_link.click()
                page.wait_for_load_state("domcontentloaded", timeout=60000)
            context.close()

        all_rows = self._dedupe(records)
        filtered = [r for r in all_rows if matches_keywords(r, keywords)]
        log.info("UP eTender: %s tenders read, %s match keywords %s", len(all_rows), len(filtered), keywords or "-")
        if keywords and all_rows and not filtered:
            self.run_errors.append(
                f"{len(all_rows)} tenders read but none matched {keywords}; raise --max-pages to scan more"
            )
        return filtered

    def _has_tender_table(self, page) -> bool:
        try:
            return bool(self._parse_html(page.content()))
        except Exception:
            return False

    def _open_list(self, page, base, wait_limit) -> bool:
        retry(lambda: page.goto(base + "/nicgep/app", wait_until="domcontentloaded", timeout=90000), "open UP eTender")
        self._wait_for_captcha(page, wait_limit)
        for path in LIST_PAGES:
            try:
                page.goto(base + path, wait_until="domcontentloaded", timeout=90000)
                self._wait_for_captcha(page, wait_limit)
                if self._has_tender_table(page):
                    return True
            except Exception as exc:
                log.warning("UP list %s failed: %s", path, exc)
        # Fallback: click a menu link from the home page
        page.goto(base + "/nicgep/app", wait_until="domcontentloaded", timeout=90000)
        for text in LIST_LINK_TEXTS:
            link = page.locator(f'a:has-text("{text}")').first
            try:
                if link.count() and link.is_visible():
                    link.click()
                    page.wait_for_load_state("domcontentloaded", timeout=60000)
                    self._wait_for_captcha(page, wait_limit)
                    if self._has_tender_table(page):
                        return True
            except Exception:
                continue
        return False

    def _wait_for_captcha(self, page, wait_limit):
        """If a CAPTCHA is visible, wait (up to wait_limit) for the operator to solve it."""
        def visible():
            try:
                loc = page.locator(CAPTCHA_SELECTORS).first
                return loc.count() > 0 and loc.is_visible()
            except Exception:
                return False

        if not visible():
            return
        if self.headless:
            raise RuntimeError("UP eTender is asking for a CAPTCHA - run with a visible browser (--no-headless)")
        log.warning("CAPTCHA shown - please solve it in the browser window (waiting up to %ss)", wait_limit)
        end = time.time() + wait_limit
        while time.time() < end and visible() and not self._has_tender_table(page):
            page.wait_for_timeout(2000)

    def _parse_page(self, page):
        return self._parse_html(page.content())

    def _parse_html(self, html: str):
        soup = BeautifulSoup(html, "html.parser")
        records = []
        for table in soup.find_all("table"):
            rows = _direct_rows(table)
            if len(rows) < 2:
                continue
            header_idx, headers = None, []
            for i, row in enumerate(rows[:3]):
                texts = [c.get_text(" ", strip=True) for c in _cells(row)]
                if any(("tender id" in t.lower() or "ref.no" in t.lower() or "nit no" in t.lower()) for t in texts):
                    header_idx, headers = i, texts
                    break
            if header_idx is None:
                continue
            id_col = next(
                (i for i, h in enumerate(headers) if any(x in h.lower() for x in ("tender id", "nit no", "reference no"))),
                None,
            )
            for row in rows[header_idx + 1:]:
                cells = _cells(row)
                if len(cells) < 2:
                    continue
                raw = {headers[i]: cells[i].get_text(" ", strip=True) for i in range(min(len(headers), len(cells)))}
                id_text = cells[id_col].get_text(" ", strip=True) if id_col is not None and id_col < len(cells) else ""
                raw.update({k: v for k, v in split_title_cell(id_text).items() if v})
                links = []
                for a in row.select("a[href]"):
                    href = a.get("href") or ""
                    if href.startswith("javascript"):
                        continue
                    url = urljoin(settings.up_etender_base_url.rstrip("/") + "/nicgep/", href)
                    in_id_cell = id_col is not None and id_col < len(cells) and a.find_parent("td") is cells[id_col]
                    if "detail_url" not in raw and ("FrontEndViewTender" in href or "DirectLink" in href or in_id_cell):
                        raw["detail_url"] = url
                    label = a.get_text(" ", strip=True).lower()
                    if any(x in label for x in ("download", "boq", "nit", "document")):
                        links.append(url)
                raw["attachment_urls"] = links
                tid = raw.get("tender_id") or extract_up_tender_id(id_text)
                if not tid:
                    self.skipped_rows += 1
                    continue
                raw["tender_id"] = tid
                records.append(raw)
        return records

    @staticmethod
    def _dedupe(items):
        out = {}
        for item in items:
            key = str(item.get("tender_id") or item.get("detail_url") or repr(item)[:100])
            out[key] = item
        return list(out.values())
