import json
import logging
import re
import time
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright

from app.config import settings
from app.collectors.common import browser_context_kwargs, dump_debug, polite_delay, retry

log = logging.getLogger(__name__)

BID_NO_RE = re.compile(r"GEM/\d{4}/[BR]/\d+", re.IGNORECASE)
BLOCK_TITLE_PATTERNS = ("access denied", "403 forbidden", "too many requests", "attention required", "just a moment")
SEARCH_INPUT_SELECTORS = (
    "#searchBid, input[name='searchBid'], input[placeholder*='Keyword' i], input[placeholder*='Search' i]"
)
NEXT_SELECTORS = (
    "#light-pagination a.next, a.page-link.next, li.next:not(.disabled) a, "
    'a[rel="next"], a:has-text("Next"), button:has-text("Next")'
)
# Card labels shown on bidplus.gem.gov.in/all-bids (DOM fallback)
CARD_LABELS = ("BID NO", "RA NO", "Items", "Quantity", "Department Name And Address", "Start Date", "End Date")
CARD_RE = re.compile(
    r"(%s)\s*:\s*(.*?)(?=(?:%s)\s*:|$)" % ("|".join(map(re.escape, CARD_LABELS)), "|".join(map(re.escape, CARD_LABELS))),
    re.IGNORECASE | re.S,
)


# Runs inside the already-loaded GeM page, so cookies, TLS fingerprint and headers are the browser's own.
API_FETCH_JS = """async ({payload, csrfName, csrfValue}) => {
  const body = new URLSearchParams({payload: JSON.stringify(payload), [csrfName]: csrfValue || ''});
  const r = await fetch('/all-bids-data', {
    method: 'POST', body, credentials: 'same-origin',
    headers: {'X-Requested-With': 'XMLHttpRequest'},
  });
  return {status: r.status, text: await r.text()};
}"""
CSRF_FIELD = "csrf_bd_gem_nk"
CSRF_COOKIE = "csrf_gem_cookie"


class BlockedError(RuntimeError):
    def __init__(self, message: str, partial_records=None):
        super().__init__(message)
        self.partial_records = list(partial_records or [])


def extract_bid_number(text: str | None) -> str | None:
    if not text:
        return None
    m = BID_NO_RE.search(str(text))
    return m.group(0).upper() if m else None


def _flat(value):
    """GeM's search index returns most fields as one-item lists: ["GEM/2026/B/1"]."""
    if isinstance(value, list):
        vals = [str(v).strip() for v in value if v not in (None, "")]
        return ", ".join(dict.fromkeys(vals)) if vals else None
    return value


def _gem_date(value):
    """GeM *_sort dates look like 2026-12-15T15:00:00Z but hold Indian time,
    so the 'Z' is dropped and normalization treats the value as IST."""
    v = _flat(value)
    if not v:
        return None
    return str(v).split(",")[0].strip().rstrip("Zz")


def normalize_gem_doc(doc: dict) -> dict | None:
    """Turn one GeM all-bids-data document into the readable keys map_fields understands."""
    flat = {str(k): _flat(v) for k, v in doc.items()}
    low = {k.lower(): k for k in flat}

    def pick(*needles, exclude=()):
        for needle in needles:
            for lk, orig in low.items():
                if needle in lk and not any(x in lk for x in exclude) and flat.get(orig) not in (None, ""):
                    return flat[orig]
        return None

    bid_no = extract_bid_number(pick("bid_number", "bidnumber", "bid_no")) or extract_bid_number(json.dumps(doc)[:2000])
    if not bid_no:
        return None
    out = {f"gem_{k}": v for k, v in flat.items()}
    out["tender_id"] = bid_no
    out["title"] = pick("category_name", "items", "item_name", "b_category", exclude=("id",))
    out["ministry"] = pick("minname", "ministry")
    out["department"] = pick("deptname", "department")
    qty = pick("total_quantity", "quantity")
    out["quantity"] = qty
    out["published_date"] = _gem_date(doc.get("final_start_date_sort") or pick("start_date", exclude=("ra_",)))
    out["closing_date"] = _gem_date(doc.get("final_end_date_sort") or pick("end_date", exclude=("ra_",)))
    b_id = str(pick("b_id", exclude=("parent", "type", "_name")) or "").split(",")[0].strip()
    base = settings.gem_base_url.rstrip("/")
    if b_id.isdigit():
        out["detail_url"] = f"{base}/showbidDocument/{b_id}"
        out["attachment_urls"] = [out["detail_url"]]
    return {k: v for k, v in out.items() if v not in (None, "")}


def find_record_list(payload):
    """Find the list of bid documents anywhere in the JSON.

    FIX: real shape is {"response": {"response": {"numFound": N, "docs": [...]}}};
    the old code never looked for "docs", so it always returned [].
    """
    if isinstance(payload, list):
        dicts = [x for x in payload if isinstance(x, dict)]
        return dicts if dicts and len(dicts) == len(payload) else []
    if isinstance(payload, dict):
        for key in ("docs", "data", "bids", "results", "items", "records"):
            val = payload.get(key)
            if isinstance(val, list) and val and all(isinstance(x, dict) for x in val):
                return val
        for val in payload.values():
            if isinstance(val, (dict, list)):
                found = find_record_list(val)
                if found:
                    return found
    return []


def parse_card_text(text: str) -> dict:
    raw = {}
    for label, value in CARD_RE.findall(text or ""):
        value = re.sub(r"\s+", " ", value).strip(" :")
        if value:
            raw.setdefault(label.strip(), value)
    rename = {"items": "title", "start date": "published_date", "end date": "closing_date", "quantity": "quantity",
              "department name and address": "department"}
    for k in list(raw):
        if k.lower() in rename:
            raw[rename[k.lower()]] = raw[k]
    return raw


class GeMCollector:
    """Browser-based collector. GeM's own all-bids-data JSON is preferred; DOM cards are the fallback."""

    def __init__(self, headless=None):
        self.headless = settings.headless if headless is None else headless
        self.run_errors: list[str] = []

    def _check_block(self, page, nav_status: int | None = None, blocked_reason: str | None = None) -> str | None:
        if blocked_reason:
            return blocked_reason
        if nav_status in (403, 429):
            return f"GeM returned HTTP {nav_status}"
        try:
            title = (page.title() or "").strip().lower()
            if any(pat in title for pat in BLOCK_TITLE_PATTERNS):
                return f"GeM blocked page title: {title}"
        except Exception:
            pass
        selectors = [s.strip() for s in settings.captcha_selectors.split(",") if s.strip()]
        for sel in selectors:
            try:
                loc = page.locator(sel).first
                if loc.count() and loc.is_visible():
                    return f"Visible CAPTCHA element detected ({sel})"
            except Exception:
                continue
        return None

    def collect(self, keywords=None, max_pages=10, known_ids=None, newest_first=False, on_page=None, max_seconds=None):
        captured: list[dict] = []
        self.run_errors = []
        self.timed_out = False
        self._deadline = time.monotonic() + float(settings.max_run_seconds if max_seconds is None else max_seconds)
        state = {"blocked": None, "capture": not keywords, "json_hits": 0, "api_busy": False}
        seen_known = set(known_ids or ())
        incremental_active = bool(settings.gem_incremental and newest_first)
        gem_host = urlparse(settings.gem_base_url).hostname or "bidplus.gem.gov.in"

        with sync_playwright() as p:
            browser = p.chromium.launch_persistent_context(
                settings.browser_profile_dir + "/gem", headless=self.headless,
                args=["--disable-blink-features=AutomationControlled"],
                ignore_default_args=["--enable-automation"],
                **browser_context_kwargs(),
            )
            page = browser.new_page()

            def on_response(response):
                try:
                    host = urlparse(response.url).hostname or ""
                    rtype = response.request.resource_type
                    # FIX: only main page / XHR answers from GeM itself count as a block,
                    # not a 403 on some image or analytics script.
                    if response.status in (403, 429) and gem_host in host and rtype in ("document", "xhr", "fetch"):
                        state["blocked"] = f"GeM returned HTTP {response.status} on {response.url}"
                        return
                    if response.status != 200 or "all-bids-data" not in response.url:
                        return
                    state["json_hits"] += 1
                    if not state["capture"] or state["api_busy"]:
                        return
                    for doc in find_record_list(response.json()):
                        rec = normalize_gem_doc(doc)
                        if rec:
                            rec["_source"] = "json"
                            captured.append(rec)
                except Exception as exc:
                    log.debug("Response parse skipped: %s", exc)

            page.on("response", on_response)
            base = settings.gem_base_url.rstrip("/")
            nav_resp = retry(
                lambda: page.goto(base + "/all-bids", wait_until="domcontentloaded", timeout=90000), "open GeM all-bids"
            )
            reason = self._check_block(page, nav_status=getattr(nav_resp, "status", None), blocked_reason=state["blocked"])
            if reason:
                browser.close()
                raise BlockedError(reason, partial_records=self._dedupe(captured))

            ui_ready = True
            try:
                page.wait_for_selector(SEARCH_INPUT_SELECTORS, timeout=30000)
            except Exception:
                ui_ready = False
                if keywords:
                    dump_debug(page, "gem-no-search-box")
                    if not settings.gem_use_api:
                        browser.close()
                        raise RuntimeError("GeM search box not found on /all-bids - page layout changed or did not load")
                    log.warning("GeM search box not found; trying the direct all-bids-data call only")
            try:
                page.wait_for_load_state("networkidle", timeout=20000)
            except Exception:
                pass

            for kw in (list(keywords) if keywords else [None]):
                if state["blocked"]:
                    break
                if self._out_of_time():
                    break
                if settings.gem_use_api:
                    try:
                        api_records = self._api_search(
                            page, browser, kw, max_pages, seen_known if incremental_active else None,
                            newest_first, on_page, state)
                    except BlockedError as exc:
                        browser.close()
                        raise BlockedError(str(exc), partial_records=self._dedupe(captured)) from None
                    except Exception as exc:
                        log.warning("Direct GeM API call failed for %r (%s); falling back to the page", kw, exc)
                        api_records = None
                    if api_records is not None:
                        captured.extend(api_records)
                        log.info("GeM %s: %s records via all-bids-data", kw or "(all)", len(api_records))
                        polite_delay()
                        continue
                    if not ui_ready:
                        msg = f"GeM search failed for {kw!r}: direct API and search box both unavailable"
                        log.warning(msg)
                        self.run_errors.append(msg)
                        continue
                if kw:
                    try:
                        def _search():
                            inp = page.locator(SEARCH_INPUT_SELECTORS).first
                            inp.fill("")
                            inp.fill(kw)
                            state["capture"] = True
                            with page.expect_response(lambda r: "all-bids-data" in r.url and r.status == 200, timeout=30000):
                                inp.press("Enter")

                        retry(_search, f"GeM search {kw!r}", max_retries=max(1, int(settings.search_max_retries)) + 1)
                        page.wait_for_timeout(1500)
                    except Exception as exc:
                        msg = f"Keyword search failed for {kw!r}: {exc}"
                        log.warning(msg)
                        self.run_errors.append(msg)
                        continue
                else:
                    page.wait_for_timeout(2500)

                for page_no in range(max_pages):
                    if self._out_of_time():
                        break
                    reason = self._check_block(page, blocked_reason=state["blocked"])
                    if reason:
                        browser.close()
                        raise BlockedError(reason, partial_records=self._dedupe(captured))

                    before = len(captured)
                    dom_rows = self._dom_records(page)
                    for rec in dom_rows:
                        rec["_source"] = "dom"
                    captured.extend(dom_rows)
                    log.info("GeM %s page %s: %s DOM rows, %s total captured", kw or "(all)", page_no + 1,
                             len(dom_rows), len(captured))
                    if not dom_rows and len(captured) == before and page_no == 0:
                        dump_debug(page, f"gem-empty-{(kw or 'all').replace(' ', '_')}")
                    if on_page:
                        on_page(page_no + 1)

                    if incremental_active and seen_known and dom_rows:
                        if all(str(r.get("tender_id") or "") in seen_known for r in dom_rows):
                            log.info("Incremental stop on page %s: all IDs already seen", page_no + 1)
                            break

                    if page_no + 1 >= max_pages:
                        break
                    next_button = page.locator(NEXT_SELECTORS).first
                    if not next_button.count() or not next_button.is_visible():
                        break
                    cls = (next_button.get_attribute("class") or "").lower()
                    if "disabled" in cls or next_button.is_disabled():
                        break
                    polite_delay()
                    try:
                        with page.expect_response(lambda r: "all-bids-data" in r.url, timeout=30000):
                            next_button.click()
                    except Exception:
                        log.info("Next click gave no new data - treating as last page")
                        break
                    page.wait_for_timeout(1200)

            browser.close()

        if keywords and not captured and len(self.run_errors) >= len(list(keywords)):
            raise RuntimeError("; ".join(self.run_errors[:3]))
        if self.timed_out:
            self.run_errors.append(f"Time budget reached; stopped early with {len(captured)} records (rest is picked up tomorrow)")
        if not captured and state["json_hits"] == 0:
            self.run_errors.append("GeM never returned all-bids-data; see debug snapshot")
        if state["blocked"]:
            raise BlockedError(state["blocked"], partial_records=self._dedupe(captured))
        return self._dedupe(captured)

    def _out_of_time(self) -> bool:
        if time.monotonic() >= getattr(self, "_deadline", float("inf")):
            self.timed_out = True
            log.warning("GeM run time budget reached - stopping and keeping what was collected")
            return True
        return False

    def _api_search(self, page, browser, kw, max_pages, known_ids, newest_first, on_page, state):
        """Call GeM's own /all-bids-data endpoint from inside the loaded page and page through it.

        Returns the records, or None when the endpoint did not answer usable JSON (caller then
        falls back to clicking through the page). Raises BlockedError on HTTP 403/429.
        """
        csrf = next((c["value"] for c in browser.cookies() if c["name"] == CSRF_COOKIE), "")
        sort = "Bid-Start-Date-Latest" if newest_first else "Bid-End-Date-Latest"
        records: list[dict] = []
        for page_no in range(1, max_pages + 1):
            if self._out_of_time():
                break
            payload = {
                "page": page_no,
                "param": {"searchBid": kw or "", "searchType": "fullText"},
                "filter": {"bidStatusType": "ongoing_bids", "byType": "all", "highBidValue": "",
                           "byEndDate": {"from": "", "to": ""}, "sort": sort},
            }
            state["api_busy"] = True
            try:
                res = page.evaluate(API_FETCH_JS, {"payload": payload, "csrfName": CSRF_FIELD, "csrfValue": csrf})
            finally:
                state["api_busy"] = False
            status = res.get("status")
            if status in (403, 429):
                raise BlockedError(f"GeM returned HTTP {status} on all-bids-data")
            if status != 200:
                return None if page_no == 1 else records
            try:
                data = json.loads(res.get("text") or "")
            except ValueError:
                return None if page_no == 1 else records
            inner = (data.get("response") or {}).get("response") if isinstance(data, dict) else None
            if not isinstance(inner, dict) or "docs" not in inner:
                return None if page_no == 1 else records
            docs = inner.get("docs") or []
            page_records = []
            for doc in docs:
                rec = normalize_gem_doc(doc)
                if rec:
                    rec["_source"] = "json"
                    page_records.append(rec)
            records.extend(page_records)
            if on_page:
                on_page(page_no)
            try:
                total = int(inner.get("numFound") or 0)
            except (TypeError, ValueError):
                total = 0
            if not docs or (total and int(inner.get("start") or 0) + len(docs) >= total):
                break
            if known_ids and page_records and all(r["tender_id"] in known_ids for r in page_records):
                log.info("Incremental stop on API page %s: all IDs already seen", page_no)
                break
            polite_delay()
        return records

    # kept for tests / fixtures
    def _json_records(self, payload):
        return [r for r in (normalize_gem_doc(d) for d in find_record_list(payload)) if r]

    def _dom_records(self, page):
        return self.parse_dom_html(page.content())

    @staticmethod
    def parse_dom_html(html: str):
        soup = BeautifulSoup(html, "html.parser")
        records = []
        base = settings.gem_base_url.rstrip("/")
        nodes = soup.select("#bidCard .card, .card, .bid_card, .border.block")
        for node in nodes:
            if node.find_parent(class_="card") is not None and node.select_one(".card"):
                continue
            text = node.get_text(" ", strip=True)
            bid_no = extract_bid_number(text)
            if not bid_no:
                continue
            raw = parse_card_text(text)
            raw["tender_id"] = bid_no
            for a in node.select("a[href]"):
                href = a.get("href") or ""
                if "showbidDocument" in href or "showradocument" in href.lower() or bid_no in a.get_text(" ", strip=True).upper():
                    raw["detail_url"] = urljoin(base, href)
                    raw["attachment_urls"] = [raw["detail_url"]]
                    break
            records.append(raw)
        return records

    @staticmethod
    def _dedupe(items):
        out: dict[str, dict] = {}
        for item in items:
            bid = (
                extract_bid_number(str(item.get("tender_id") or ""))
                or extract_bid_number(str(item.get("bid_number") or ""))
                or extract_bid_number(json.dumps(item, sort_keys=True)[:300])
            )
            key = bid or str(item.get("tender_id") or item.get("detail_url") or json.dumps(item, sort_keys=True)[:100])
            existing = out.get(key)
            if existing and existing.get("_source") == "json" and item.get("_source") == "dom":
                continue
            out[key] = item
        return list(out.values())
