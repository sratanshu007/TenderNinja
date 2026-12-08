# GeM & UP eTender Scraper — Python backend

A modular backend implementing the supplied 2026 handover specification: separate GeM and UP eTender collectors, normalization, PostgreSQL/SQLite persistence, composite-key upserts, run logs, CSV/JSON exports, and a FastAPI interface.

## Important portal integration note

The source specification explicitly requires inspecting the live portal Network/DOM before hardcoding selectors. Government portal markup, search endpoints, pagination, and session behavior can change. This project therefore uses conservative JSON-response capture plus semantic DOM/table fallbacks and keeps the browser session persistent. **Before production use, validate the live GeM bid-list URL/selectors and the current UP NIC search workflow with an authorized operator.** This generated implementation has not been live-validated against either portal and does not claim that every listing is currently extractable.

UP eTender CAPTCHA is not bypassed. Run with a visible browser, complete any CAPTCHA manually, and use the authenticated/persisted browser session. The collector parses the page currently open and follows visible Next links. Search filters may need operator selection depending on the portal's current workflow.

## Quick start after the 2026-12-03 fix

```bash
pip install -r requirements.txt
cp .env.example .env          # HEADLESS=false, BROWSER_CHANNEL=chrome (uses your Google Chrome)
python -m app.cli GEM --keywords "laptop,computer" --max-pages 3
python -m app.cli UP_ETENDER --keywords "road,building" --max-pages 20
```

If a run still prints `records_seen: 0`, open the newest files in `debug/` (HTML + screenshot) and check
`GET /runs` errors - they show exactly what the portal returned.

UP eTender filters keywords **after** reading the list, so use a larger `--max-pages` (each page ~10-20 tenders).

## 1. Local setup (macOS/Linux)

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
playwright install chromium
cp .env.example .env
```

Default storage is local SQLite (`./tenders.db`). For PostgreSQL, create a database and set in `.env`:

```dotenv
DATABASE_URL=postgresql+psycopg://USER:PASSWORD@HOST:5432/tenders
```

Keep credentials in `.env`; never commit it. Set `API_KEY` to a long random value before exposing the API beyond localhost.

## 2. Run collectors

Visible browser (recommended first run):

```bash
python -m app.cli GEM --keywords "computer,IT hardware" --max-pages 5
python -m app.cli UP_ETENDER --keywords "road,building" --max-pages 5
```

The UP eTender collector opens a persistent browser profile at `.browser-profile/up-etender`. Complete any CAPTCHA/session checkpoint manually. The browser profile preserves session state between runs. Do not share this profile or its cookies.

For headless runs after validating session and portal behavior:

```bash
HEADLESS=true python -m app.cli GEM --max-pages 20 --headless
```

## 3. Start API

```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Interactive API docs: `http://127.0.0.1:8000/docs`

Main endpoints:

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | Health and row count |
| POST | `/scrape/GEM?keywords=...&max_pages=10` | Run GeM collector |
| POST | `/scrape/UP_ETENDER?keywords=...&max_pages=10` | Run UP eTender collector |
| GET | `/tenders?portal=GEM&keyword=...` | Search stored tenders |
| GET | `/tenders/{portal}/{tender_id}` | Tender detail |
| GET | `/runs` | Scrape run history/errors |
| GET | `/export.csv?portal=GEM` | CSV export |
| GET | `/export.json?portal=UP_ETENDER` | JSON export |

If `API_KEY` is set, protected endpoints require header `X-API-Key: YOUR_KEY`.

Example:

```bash
curl -X POST 'http://127.0.0.1:8000/scrape/GEM?keywords=computer&max_pages=3' -H 'X-API-Key: YOUR_KEY'
curl 'http://127.0.0.1:8000/tenders?portal=GEM' -H 'X-API-Key: YOUR_KEY'
```

## 4. Daily scheduling

Set `SCHEDULE_ENABLED=true`, `SCHEDULE_HOUR=6`, `SCHEDULE_MINUTE=30`, and keyword environment variables. The API process runs the scheduler at the configured local timezone. For production, prefer a dedicated single scheduler/worker process so multiple API replicas do not launch duplicate jobs.

## 5. Data model

`tenders` stores portal, tender/bid ID, title and description, department/ministry, location/state/district, category, quantity, estimated value (numeric and raw), EMD, published/closing/opening timestamps, normalized status, detail URL, attachment URLs, raw source fields, `scraped_at`, `last_seen_at`, and audit timestamps. Unique constraint: `(portal, tender_id)`. Repeated records update existing rows (upsert behavior).

`scrape_runs` stores start/end time, status, pages/record counts, errors, and notes.

## 6. Rate limiting, retries and compliance

The collector waits a randomized 2–6 seconds between page transitions (configurable), and shared retry helper provides exponential backoff for transient failures. Collectors are sequential, not aggressively parallel. Respect each portal's current terms, robots/access rules, and rate limits. Do not attempt CAPTCHA circumvention, access-control bypass, or hidden/private endpoints. Stop collection if the portal blocks or asks for additional verification.

## 7. Exports and Google Sheets / webhook

CSV and JSON exports are implemented. The specification lists Google Sheets, webhook, and API as output targets; API is implemented and can be consumed by downstream integrations. Google Sheets and arbitrary webhook delivery are **not enabled in this first backend build** because credentials, destination spreadsheet, and webhook contract were not supplied. Add them as adapters once those details are available.

## 8. Tests

```bash
pytest
```

## 9. Production checklist

- Verify live GeM bid-list route, XHR/JSON payload shape, pagination, and detail-page fields.
- Verify UP eTender result filters, table headers, pagination, detail links, and document links with an authorized operator session.
- Add portal-specific detail-page parsers for fields only available after opening each tender.
- Test with real sample listings and compare each mapped field against the portal.
- Configure PostgreSQL backups, HTTPS/reverse proxy, API key rotation, log retention, monitoring, and a dedicated scheduler process.
- Confirm portal terms and obtain any required permissions before scheduled collection.
