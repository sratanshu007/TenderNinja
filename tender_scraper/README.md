# TenderNinja Government Tender Scraper

Modular Python 3.12+ scraping engine for **GeM (Government e-Marketplace)** and **Uttar Pradesh e-Tender (NIC GePNIC)**, connected directly to the TenderNinja Supabase backend (`public.tenders` & `public.run_logs`).

## Architecture

```
tender_scraper/
├── scrapers/
│   ├── base_scraper.py      # Rate limit, exponential backoff, robots.txt, gate detection
│   ├── gem_scraper.py       # GeM BidPlus session/CSRF + search + PDF enrichment
│   └── up_tender_scraper.py # UP e-Tender listing + detail page parser
├── database/
│   ├── models.py            # tenders, tender_documents, tender_corrigenda, tender_sources, scrape_jobs, scrape_logs
│   ├── connection.py        # PostgreSQL / SQLite SQLAlchemy setup
│   └── supabase_sync.py     # Syncs tenders, corrigenda, and run_logs to TenderNinja Supabase
├── extraction/
│   ├── tender_parser.py     # HTML/JSON, IST dates, INR/Lakh/Crore, eligibility parsers
│   └── pdf_parser.py        # Public PDF download, pypdf text extraction, regex conditions
├── services/
│   ├── deduplication.py     # Deduplicate by (source_portal, tender_id) & merge keywords
│   ├── change_detector.py   # Corrigendum & deadline change history
│   └── search.py            # Multi-filter tender query helper
├── scheduler/
│   └── jobs.py              # APScheduler: 30-min discovery, corrigendum check, daily refresh
├── config/
│   └── settings.py
├── tests/
│   ├── fixtures/            # Saved HTML & PDF test fixtures
│   └── test_scraper.py
├── main.py
├── requirements.txt
└── .env.example
```

## Installation

```bash
cd tender_scraper
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `.env` to sync scraped tenders directly to the TenderNinja app & admin panel.

## Commands

Initialize local database tables:
```bash
python main.py --init-db
```

Run individual scrapers:
```bash
python main.py --portal gem --keywords "steel almirah,office chair"
python main.py --portal up
python main.py --portal all
```

Search stored tenders:
```bash
python main.py --search "almirah" --state "Uttar Pradesh"
```

Start scheduled scraping (every 30 min discovery, corrigendum checks, daily full refresh):
```bash
python main.py --schedule
```

Run automated tests:
```bash
pytest -v
```
