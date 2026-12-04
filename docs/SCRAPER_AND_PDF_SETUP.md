# Tender data flow: scraper + bid document reader

```
gem_up_etender_scraper  (Python, FastAPI :8000)   -> collects tender LISTINGS only (GeM, UP eTender)
          │  backend/src/services/tenders/scraperBridge.ts  (match-now: start scrape, wait, store open tenders)
          ▼
Supabase Postgres  public.tenders
          ▲
          │  backend/src/services/tenders/pdfService.ts  (downloads the GeM bid PDF)
gem_bid_reader          (Python, run by the backend)  -> reads the bid PDF: EMD, turnover, experience,
                                                         MSE / startup exemption, MSE preference, past
                                                         performance, bid validity, documents ...
          ▼
GET /api/tenders/:id/details  -> mobile "Conditions" card
```

## Once-a-day rule and PDF cache

- **GeM listings: once per India day**, at `GEM_DAILY_FETCH_TIME` (default 06:00). Every path that used to
  call GeM — the cron, "match now" in the app, the admin "fetch" button, dev-match — goes through
  `services/tenders/dailyFetch.ts`, which checks `run_logs` and skips if today's fetch already succeeded.
  A failed attempt may retry after 2 hours (max 3 a day). Admin can fetch again on purpose with
  `POST /api/tenders/sources/GEM/fetch?force=1`. An hourly catch-up runs the fetch if the server was down at 06:00.
- **Right after the daily fetch** the new open tenders' bid PDFs are read (`ENRICH_BATCH`, default 100).
- **Each bid PDF is downloaded from GeM once.** It is kept in the private Supabase Storage bucket
  `tender-pdfs` (or `PDF_CACHE_DIR` on disk if Supabase is not configured). Opening the PDF in the app,
  reading details again, and the daily job all use the stored copy. Empty RA documents are remembered too.
- A tender read by gem_bid_reader is never read again unless `?force=1` (which re-reads the stored copy).
- New businesses added after the day's fetch get their keywords included in the next day's fetch.
- The scraper's own scheduler is off (`SCHEDULE_ENABLED=false`): the backend starts it once a day.

Gemini is optional. Without `GEMINI_API_KEY` the reader's values and a fact-only summary are used.
With it, Gemini only fills values the reader could not find and writes the summary.

## 1. One-time setup (laptop / server)

**Database first** — run once in the Supabase SQL editor (safe to run again):
`supabase/migrations_daily_fetch_pdf_cache.sql`. It creates `job_locks` (without it no cron job could run),
the `run_logs` columns the admin dashboard reads, the `tender-pdfs` bucket, and the
`tender_documents` / `tender_corrigenda` tables the `/api/gem/*` routes use.

```bash
# backend
cd backend && npm ci && cp .env.example .env      # fill DATABASE_URL, JWT secrets ...

# bid document reader (used by the backend)
cd ../gem_bid_reader
python3 -m venv .venv
.venv/bin/pip install -r requirements-runtime.txt          # Windows: .venv\Scripts\pip ...

# scraper service
cd ../gem_up_etender_scraper
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/playwright install --with-deps chromium          # or BROWSER_CHANNEL=chrome on a laptop with Chrome
cp .env.example .env                                         # set API_KEY, same value as SCRAPER_API_KEY in backend/.env
```

The backend finds `gem_bid_reader/.venv` by itself. If Python lives elsewhere set
`BID_READER_DIR` / `BID_READER_PYTHON` in `backend/.env`.

## 2. Run

```bash
cd gem_up_etender_scraper && .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
cd backend && npm run dev
```

Check a single tender's document reading without the app:

```bash
cd gem_bid_reader && .venv/bin/python -m bid_reader.cli https://bidplus.gem.gov.in/showbidDocument/10231506
```

## 3. Docker (backend)

Build from the repository root — the image includes gem_bid_reader:

```bash
docker build -f backend/Dockerfile -t tenderninja-backend .
```

## 4. Mobile app: "Unauthorized: missing bearer token"

The app sends the login token on every call. This error means the token was dropped on the way,
almost always because `EXPO_PUBLIC_BACKEND_URL` (eas.json) redirects (http -> https, or to another
host) — Android removes the Authorization header on redirects. The app now retries once on the
redirected https address of the same site and otherwise shows the exact cause. Fix it for good by
putting the final https backend address in `mobile/eas.json` and checking that the reverse proxy
forwards the `Authorization` header.

## 5. Things to watch

- GeM may refuse cloud-server IPs. If PDFs fail with HTTP 403 / not a PDF, run the backend's document
  reading from an Indian office/home connection, or install Playwright in `gem_bid_reader` so it can
  retry with a browser session.
- Scanned (image-only) bid PDFs need OCR: the reader reports them; Gemini (if configured) can read them.
- `GET /api/tenders/:id/details?force=1` reads a document again and replaces stored values.
- Failed readings are retried by the next daily run, up to 3 times (`enrich_attempts`).

## Tests

```bash
cd backend && npx vitest run          # real python reader on sample PDFs; with TEST_DATABASE_URL also the daily
                                      # fetch + cache against a real Postgres loaded with supabase/schema.sql
cd gem_bid_reader && pytest
cd gem_up_etender_scraper && pytest   # browser tests run when Chrome/Chromium is present
```
