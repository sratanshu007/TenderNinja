# Starts the scraper service and the backend, each in its own window.
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Start-Process powershell -ArgumentList '-NoExit', '-Command', "cd '$Root\gem_up_etender_scraper'; .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000"
Start-Process powershell -ArgumentList '-NoExit', '-Command', "cd '$Root\backend'; npm run dev"
Write-Host "Started scraper (http://127.0.0.1:8000/health) and backend. Close those windows to stop."
