# Fix: "data nahi nikal raha" (2026-12-03)

Root causes found and fixed:

1. **GeM keyword search always failed** - `gem.py` called `retry(..., max_retries=...)` but `retry()` did not accept
   that argument, so every keyword threw `TypeError`, was logged as "Keyword search failed" and skipped -> 0 records.
2. **GeM JSON was never read** - real response is `{"response": {"response": {"docs": [...]}}}`; the parser never
   looked for `docs`, and GeM fields are one-item lists (`"b_bid_number": ["GEM/2026/B/..."]`). New
   `normalize_gem_doc()` maps bid no., items, ministry, department, quantity, start/end date, document link.
3. **False "blocked" stops** - any 403/429 on any resource (image, analytics) aborted the GeM run. Now only GeM
   page/XHR answers count.
4. **GeM pagination** - waits for the next all-bids-data answer after clicking Next; stops cleanly on the last page.
   Initial unfiltered page is no longer mixed into keyword results.
5. **UP eTender never reached a tender list** - it opened the home page, slept 180 s and parsed whatever was there;
   keywords were ignored. Now opens the public *Latest Active Tenders* list (no CAPTCHA), follows `Next >`
   (`#linkFwd`), parses `[Title] [Ref No] [Tender ID]` cells, and filters keywords locally. CAPTCHA wait happens only
   if a CAPTCHA is actually visible.
6. **Nested layout tables** on NIC pages confused the table parser - now uses direct rows only.
7. **Dates swapped** - ISO dates went through `dayfirst=True` (5 Dec 2026 -> 12 May 2026). Fixed.
8. **Bot user agent** (`compatible; ...Collector`) is often refused - default is now the browser's own UA.
   New `BROWSER_CHANNEL=chrome` uses installed Google Chrome.
9. **Zero-record debugging** - when a page gives 0 rows, HTML + screenshot go to `./debug/`.

Tests: `tests/test_collectors_e2e.py` runs both collectors in a real browser against a local fake portal
(`tests/mock_portal/`). Live portals still need one check run on your machine.

# Changes & Verification Report (`gem_up_etender_scraper`)

## Implemented Tasks

1. **Preserve partial data on block**: Added `BlockedError(RuntimeError)` with `partial_records` in `app/collectors/gem.py`; `service.run_collector()` saves partial records and marks `ScrapeRun.status = "blocked"`; `scheduler.is_in_block_cooldown()` skips scheduled runs within `BLOCK_COOLDOWN_HOURS` (default `6`).
2. **Reliable block detection**: Replaced HTML substring checks with navigation HTTP `403`/`429`, block `<title>` patterns, and visible CAPTCHA element checks (`CAPTCHA_SELECTORS`).
3. **Keyword search failure handling**: Added `SEARCH_MAX_RETRIES` (default `1`) and skipped failed keywords instead of paginating unfiltered results.
4. **Dedupe key robustness**: Added `extract_bid_number()` (`GEM/\d{4}/[BR]/\d+`) for DOM label variants and `_dedupe()` fallback while preserving JSON-over-DOM preference.
5. **Safe incremental crawl**: `service.run_collector()` passes `known_ids` to `GeMCollector.collect()`; stop-on-known is gated on `GEM_INCREMENTAL` (default `false`) and `newest_first=True`.
6. **Stale status refresh**: Added `refresh_statuses()` called at the end of every run and daily via scheduler.
7. **Config & CLI hygiene**: Added `tzdata` to `requirements.txt` and `argparse.BooleanOptionalAction` (`default=None`) for `--headless` in `app/cli.py`.
8. **API safety & concurrency**: `main.py` uses `secrets.compare_digest`, configurable `CORS_ORIGINS` (default none), localhost-only guard when `API_KEY` is empty, per-portal lock (`HTTP 409` on concurrent scrape), and `BackgroundTasks` returning `run_id` immediately.
9. **Operator capture tool**: Added `app/tools/capture_sample.py` (visible browser, 1 page, manual run only).
10. **UP eTender parsing**: Added `extract_up_tender_id()` splitting combined cells and enforcing `len <= 255`, skipping invalid rows.

## Test Results

Verified via `pytest -q` (all tests in `tests/test_normalization.py` and `tests/test_review_fixes.py`, offline/mocked).

## NOT Verified Live

- `#searchBid`, `all-bids-data`, and Next-button selectors on `bidplus.gem.gov.in`
- GeM default sort order (`newest_first` control)
- UP eTender real table column headers on `etender.up.nic.in`
