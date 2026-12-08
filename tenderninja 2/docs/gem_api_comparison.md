# TenderNinja Independent GeM Data API — Architecture & Comparison

## 1. Observable GeM Data API Behavior (API.SH-Comparable)

| Capability | Endpoint | Description |
|---|---|---|
| Bid Listing & Search | `GET /api/gem/bids` | Paginated GeM bids & RAs with keyword, bid type (`BID`/`RA`), status, category, ministry, department, organisation, state, city, closing date range, and sorting filters. |
| Individual Bid / RA Lookup | `GET /api/gem/bid/:bidNumber` | Full structured bid record including basic info, financial terms, eligibility criteria, required documents, technical/ATC clauses, field-level source attribution, and parent-bid fallback for Reverse Auctions (`GEM/YYYY/R/...`). |
| Bid Documents | `GET /api/gem/bid/:bidNumber/documents` | Bid PDF, Parent Bid PDF (for RAs), Buyer ATC, Technical Specifications, and BOQ document URLs, hashes, and download/extraction status. |
| Corrigenda | `GET /api/gem/bid/:bidNumber/corrigenda` | Published corrigenda, change summaries, and revised document references. |
| Evaluation Results | `GET /api/gem/bid/:bidNumber/results` | Publicly published technical/financial evaluation or contract award status, when available. |
| Buyer Directory | `GET /api/gem/buyers` | Distinct ministries, departments, and organisations with active bid counts. |
| Category Directory | `GET /api/gem/categories` | Distinct item categories with active bid counts. |
| Pipeline Health | `GET /api/gem/health` | Scraper connectivity, database status, total/parsed/pending/failed bid counts, and pipeline state breakdown. |

---

## 2. Repository Audit & Existing Defects

1. **No `/api/gem/*` REST API**: `backend/src/routes/tenders.ts` only exposes app-specific `/api/tenders/feed`, `/api/tenders/match-now`, and `/api/tenders/:id/details`.
2. **Missing Field-Level Provenance**: `pdfPipeline.ts` extracts `est_value_rs`, `emd_rs`, `turnover_req_lakh`, `experience_req_years`, `mse_exemption`, `startup_exemption`, `mse_preference`, and `documents`, but does not attach standardized `{ value, status, source_document, source_url, page_number, original_text, extraction_method, confidence }` metadata.
3. **Pipeline State Tracking**: `public.tenders.extraction_status` only tracks `pending | parsed | failed` instead of full lifecycle states (`DISCOVERED -> DOWNLOADING -> DOWNLOADED -> PARSING -> VALIDATING -> COMPLETED`, plus `DOWNLOAD_FAILED | PARSE_FAILED | VALIDATION_FAILED | NEEDS_MANUAL_REVIEW`).
4. **Zero-Cost Independence**: All data comes from `gem_up_etender_scraper` (public `bidplus.gem.gov.in` pages & PDFs) + deterministic regex/table parsing, with optional Gemini enrichment only when `GEMINI_API_KEY` is configured.

---

## 3. Architecture Diagram

```text
[gem_up_etender_scraper (Python FastAPI :8000)]
   │  Scrapes public GeM All Bids, RA parent bids, ATC, BOQ, Corrigenda
   ▼
[backend/src/services/tenders/scraperBridge.ts]
   │  Idempotent upsert into public.tenders + tender_documents + tender_corrigenda
   ▼
[Supabase PostgreSQL (Storage Only)]
   │  tenders, tender_documents, tender_corrigenda, extraction_meta
   ▼
[backend/src/routes/gem.ts (/api/gem/*)]
   │  Auth + Zod validation + Rate limiting + Structured JSON
   ▼
[Mobile App & Web Admin]
```
