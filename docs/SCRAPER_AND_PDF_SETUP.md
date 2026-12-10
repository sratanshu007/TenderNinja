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

- **The scraper runs ONLY on your own computer (Indian IP), when YOU start it.** GeM blocks foreign IPs, so the
  deployed backend never scrapes (keep `DISABLE_REMOTE_GEM_FETCH=true` in its `.env`; Render turns it off by itself).
  On your laptop, from `backend/`:

  ```
  npm run scrape                 # keywords of all active businesses -> GeM -> database -> match -> read new PDFs
  npm run scrape -- --visible    # same, with a visible Chrome (use this for the first check)
  npm run scrape -- --pages=2 --keywords=10 --limit=25
  npm run scrape -- --enrich-only   # no GeM listing scrape, only re-match + read PDFs already stored
  ```
  It needs no running scraper service (it starts the scraper itself) and uses `backend/.env` for the database.
- **Rules that protect you from a GeM block:** one scrape per India day; if today's try failed or was blocked it is
  NOT repeated (`--force` overrides on purpose); and the scraper stops itself after `GEM_FETCH_WINDOW_MINUTES`
  (default 30), keeps what it collected and notes "Time budget reached".
- *Optional, server-style automation* (06:00-06:30 IST window, `ENABLE_CRON=true`, `DISABLE_REMOTE_GEM_FETCH=false`)
  still exists in `services/tenders/dailyFetch.ts` for a machine that is always on in India. Not used on the laptop.
- **Right after the daily fetch** the new open tenders' bid PDFs are read (`ENRICH_BATCH`, default 100).
- **Each bid PDF is downloaded from GeM once.** It is kept in the private Supabase Storage bucket
  `tender-pdfs` (or `PDF_CACHE_DIR` on disk if Supabase is not configured). Opening the PDF in the app,
  reading details again, and the daily job all use the stored copy. Empty RA documents are remembered too.
- A tender read by gem_bid_reader is never read again unless `?force=1` (which re-reads the stored copy).
- New businesses added after the day's fetch get their keywords included in the next day's fetch.
- The scraper's own scheduler is off (`SCHEDULE_ENABLED=false`): the backend starts it once a day.

The AI is optional (OpenAI). Without `OPENAI_API_KEY` the reader's values and a fact-only summary are used.
With it, OpenAI only fills values the reader could not find and writes the summary. Models: `OPENAI_MODEL` (chat/summary,
default `gpt-4o-mini`) and `OPENAI_PDF_MODEL` (reads the PDF itself, default `gpt-4o`).

## Keywords per plan

Free trial: **3 keywords**, and the user may swap **one** keyword **one time** (then locked until a paid plan).
Paid plans follow `PLAN_*` (Starter 5, Pro 15, Consultant 25). The rule is enforced in the backend
(`services/billing/keywordPolicy.ts`, used by `POST/PATCH /api/businesses`); `/api/auth/me` returns
`keyword_limit` and `keyword_changes_left`. Run `supabase/migrations_trial_keyword_lock.sql` once
(the backend also adds the column by itself if it is missing).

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
- Scanned (image-only) bid PDFs need OCR: the reader reports them; OpenAI (if configured) can read them.
- `GET /api/tenders/:id/details?force=1` reads a document again and replaces stored values.
- Failed PDF readings are retried by the next daily run, up to 3 times (`enrich_attempts`).

## Tests

```bash
cd backend && npx vitest run          # real python reader on sample PDFs; with TEST_DATABASE_URL also the daily
                                      # fetch + cache against a real Postgres loaded with supabase/schema.sql
cd gem_bid_reader && pytest
cd gem_up_etender_scraper && pytest   # browser tests run when Chrome/Chromium is present
```
