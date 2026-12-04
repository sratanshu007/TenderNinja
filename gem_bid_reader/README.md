# GeM Bid Document Reader

Separate from the scraper. The scraper only collects the tender list; this tool opens a tender's
GeM bid document (PDF) and pulls out the conditions:

Estimated value, EMD (required / amount / bank), ePBG, minimum turnover, years of experience,
MSE exemption, startup exemption, MSE / MII purchase preference, past performance %, bid offer validity,
bid end / opening time, ministry, department, organisation, office, item category, quantity,
type of bid, evaluation method, bid to RA, contract period, documents required.

## Setup
```bash
pip install -r requirements.txt
```

## 1. One tender
```bash
python -m bid_reader.cli https://bidplus.gem.gov.in/showbidDocument/10230065
python -m bid_reader.cli downloaded_bid.pdf
```

## 2. All open tenders from the scraper's database
```bash
python -m bid_reader.cli --db ../gem_up_etender_scraper/tenders.db --limit 50
```
Results go into a new table `tender_conditions` (tender_id, status ok/failed, error, conditions_json).
The scraper's own tables are not touched. Already-read tenders are skipped; `--refresh` reads again,
`--all` includes closed tenders. Waits ~3-6 s between downloads (`--delay`).

## 3. As a service for the app
```bash
uvicorn bid_reader.api:app --host 127.0.0.1 --port 8100
```
- `GET  /conditions?url=<GeM bid document link>`
- `POST /conditions` with form field `file` (the PDF)

Only `bidplus.gem.gov.in` / `gem.gov.in` links are accepted. Results are cached for 24 h.
If `READER_API_KEY` is set, the app must send it as `X-API-Key: <key>` or
`Authorization: Bearer <key>`; leave it empty and no token is needed.

Every answer has `fields_found` (how many values were found) and `raw_values` (the text as read
from the PDF), so a wrong number can be traced.

## Limits
- Tested on GeM-style sample PDFs, not yet on live GeM documents. Run it on 5-10 real bids first and
  compare with the PDF; if a field comes out empty, send that PDF and the label can be adjusted.
- Scanned (image-only) PDFs need OCR and are reported as an error.
- GeM may refuse downloads from cloud servers; then run it from an office/home connection.

## Tests
```bash
pytest
```
