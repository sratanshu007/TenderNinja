# TenderNinja one-shot local setup for Windows.
# Run in PowerShell from the project folder:   powershell -ExecutionPolicy Bypass -File .\setup.ps1
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

function Say($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Need($cmd, $hint) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { Write-Host "Missing: $cmd  ->  $hint" -ForegroundColor Red; exit 1 }
}
function Run($exe, $argList) {
  & $exe @argList
  if ($LASTEXITCODE -ne 0) { throw "Command failed: $exe $($argList -join ' ')" }
}

Say "Checking tools"
Need node "install Node 20+ (LTS) from https://nodejs.org"
Need npm  "comes with Node"
$Py = $null
foreach ($c in @('py', 'python')) { if (Get-Command $c -ErrorAction SilentlyContinue) { $Py = $c; break } }
if (-not $Py) { Write-Host "Missing: Python  ->  install Python 3.10+ from https://python.org (tick 'Add to PATH')" -ForegroundColor Red; exit 1 }
$PyArgs = @(); if ($Py -eq 'py') { $PyArgs = @('-3') }
$major = [int](node -p "process.versions.node.split('.')[0]")
if ($major -lt 20) { Write-Host "Node 20+ required (you have $major)" -ForegroundColor Red; exit 1 }

Say "1/4 Backend (npm ci)"
Set-Location "$Root\backend"
# npm ci wipes node_modules first, which Windows refuses (EBUSY) while VS Code / antivirus hold files open and
# can leave a half-deleted folder. So: complete install (tsc present) -> skip; otherwise repair in place with
# `npm install`, which never deletes first.
if (Test-Path "node_modules\.bin\tsc.cmd") {
  Write-Host "node_modules already complete -> skipping install"
} else {
  Run npm @('install', '--no-audit', '--no-fund')
}
if (-not (Test-Path .env)) { Copy-Item .env.example .env }

Say "2/4 Bid document reader (Python venv)"
Set-Location "$Root\gem_bid_reader"
if (-not (Test-Path .venv)) { Run $Py ($PyArgs + @('-m', 'venv', '.venv')) }
Run ".\.venv\Scripts\python.exe" @('-m', 'pip', 'install', '-q', '-r', 'requirements-runtime.txt')

Say "3/4 Scraper (Python venv + browser)"
Set-Location "$Root\gem_up_etender_scraper"
if (-not (Test-Path .venv)) { Run $Py ($PyArgs + @('-m', 'venv', '.venv')) }
Run ".\.venv\Scripts\python.exe" @('-m', 'pip', 'install', '-q', '-r', 'requirements.txt')
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LocalAppData\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($chrome) {
  Write-Host "Google Chrome found -> scraper will use it (BROWSER_CHANNEL=chrome)"
  (Get-Content .env) -replace '^BROWSER_CHANNEL=.*', 'BROWSER_CHANNEL=chrome' | Set-Content .env
} else {
  Run ".\.venv\Scripts\python.exe" @('-m', 'playwright', 'install', 'chromium')
}

Say "4/4 Checks"
Set-Location "$Root\backend"
Run npx @('tsc', '--noEmit')
Write-Host "backend typecheck OK"
Set-Location "$Root\gem_up_etender_scraper"
Run ".\.venv\Scripts\python.exe" @('-m', 'pip', 'install', '-q', 'pytest')
& ".\.venv\Scripts\python.exe" -m pytest -q 2>&1 | Select-Object -Last 2

Write-Host @"

Setup done. Now fill these (the files already exist):
  backend\.env                     DATABASE_URL, JWT_*_SECRET, OPENAI_API_KEY, SCRAPER_API_KEY
  gem_up_etender_scraper\.env      API_KEY  (same value as SCRAPER_API_KEY in backend\.env)
Run once in the Supabase SQL editor:
  supabase\migrations_daily_fetch_pdf_cache.sql, supabase\migrations_trial_keyword_lock.sql
  (supabase\schema.sql first, only for a brand-new database)

Start both services:   powershell -ExecutionPolicy Bypass -File .\run.ps1
First scraper check (visible browser):
  cd gem_up_etender_scraper
  .\.venv\Scripts\python.exe -m app.cli GEM --keywords laptop --max-pages 1 --no-headless
"@
