#!/usr/bin/env bash
# TenderNinja one-shot local setup (macOS / Linux). Run from the project root:  bash setup.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing: $1  ->  $2"; exit 1; }; }

say "Checking tools"
need node "install Node 20+ from https://nodejs.org"
need npm  "comes with Node"
need python3 "install Python 3.10+"
node -e 'process.exit(Number(process.versions.node.split(".")[0])>=20?0:1)' || { echo "Node 20+ required"; exit 1; }

say "1/4 Backend (npm ci)"
cd "$ROOT/backend" && npm ci --no-audit --no-fund
[ -f .env ] || cp .env.example .env

say "2/4 Bid document reader (Python venv)"
cd "$ROOT/gem_bid_reader"
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q -r requirements-runtime.txt

say "3/4 Scraper (Python venv + browser)"
cd "$ROOT/gem_up_etender_scraper"
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q -r requirements.txt
[ -f .env ] || cp .env.example .env
if [ -d "/Applications/Google Chrome.app" ] || command -v google-chrome >/dev/null 2>&1; then
  echo "Google Chrome found -> scraper will use it (BROWSER_CHANNEL=chrome)"
  grep -q '^BROWSER_CHANNEL=chrome' .env || sed -i.bak 's/^BROWSER_CHANNEL=.*/BROWSER_CHANNEL=chrome/' .env && rm -f .env.bak
else
  .venv/bin/playwright install chromium
fi

say "4/4 Checks"
cd "$ROOT/backend" && npx tsc --noEmit && echo "backend typecheck OK"
cd "$ROOT/gem_up_etender_scraper" && .venv/bin/pip install -q pytest && .venv/bin/python -m pytest -q 2>&1 | tail -2

cat <<MSG

Setup done. Now fill these (the files already exist):
  backend/.env                        DATABASE_URL, JWT_*_SECRET, OPENAI_API_KEY, SCRAPER_API_KEY, MSG91/Razorpay if used
  gem_up_etender_scraper/.env         API_KEY  (same value as SCRAPER_API_KEY in backend/.env)
Run once in the Supabase SQL editor (in this order):
  supabase/schema.sql  (new DB only), supabase/migrations_daily_fetch_pdf_cache.sql, supabase/migrations_trial_keyword_lock.sql

Start (two terminals):
  cd gem_up_etender_scraper && .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
  cd backend && npm run dev

First scraper check (Indian IP, visible browser): 
  cd gem_up_etender_scraper && .venv/bin/python -m app.cli GEM --keywords laptop --max-pages 1 --no-headless
MSG
