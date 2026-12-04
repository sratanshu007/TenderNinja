# GeM & UP eTender Scraper — Audit & Fixes Report

## 1. Fixed Bugs & Improvements

| Area | Issue Found | Fix Implemented | File |
|---|---|---|---|
| **Ministry Field** | `ministry` was missing from `ALIASES` and never saved | Added `"ministry": ["ministry", "ministry name", "ministry/state"]` | `app/normalization.py` |
| **IST Timezone** | Naive dates defaulted to UTC (5h30m deadline offset) | Naive dates now parse as `Asia/Kolkata` (`IST`) and convert to UTC | `app/normalization.py` |
| **Tender Status** | Expired tenders stayed `"Active"` | `normalize_status(value, closing_date)` marks past deadlines as `"Closed"` | `app/normalization.py` |
| **JSON vs DOM Priority** | `_dedupe()` let poorer DOM rows overwrite richer JSON rows | Tagged `_source` (`json` vs `dom`); `_dedupe()` never overwrites `json` with `dom` | `app/collectors/gem.py` |
| **Retry & Logging** | `retry()` was unused; keyword search failures were silently swallowed | Wired `retry()` for page load and keyword search; added warning logs | `app/collectors/gem.py` |
| **Block Detection** | No stop on `403`, `429`, `Access Denied`, or CAPTCHA | Stops immediately and raises `RuntimeError` recorded in `ScrapeRun.errors` | `app/collectors/gem.py` |
| **Incremental Crawl** | Re-crawled all pages every run | Added `known_ids` early-stop when a page contains only already-seen IDs | `app/collectors/gem.py` |
| **Scheduler** | UP eTender ran unattended at 6:32 despite needing human CAPTCHA; `minute+2` could overflow `60` | Removed UP eTender from cron (manual-only); normalized `minute % 60` | `app/scheduler.py` |
| **Docker & Deps** | `.env.example` had `HEADLESS=false` and placeholder email; `requirements.txt` had unpinned Playwright + unused `httpx`, `pandas`, `openpyxl` | Set `HEADLESS=true`, `support@tenderninja.in`, pinned `playwright==1.49.0`, removed unused deps | `.env.example`, `requirements.txt` |

---

## 2. Verification & Deliverables

- **Python Test Suite**: Verified via `gem_up_etender_scraper/.venv/bin/pytest -v`.
- **Fixed Zip Archive**: `/Users/sratanshushukla/Downloads/gem_up_etender_scraper.zip` (excludes `.venv`, `.env`, `.browser-profile`, `__pycache__`).
- **Operational Note**: Run GeM scraping from an Indian residential/office IP (not foreign VPS) and never log into a seller account inside `.browser-profile`.
