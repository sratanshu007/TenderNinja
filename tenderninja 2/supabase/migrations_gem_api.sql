-- TenderNinja Independent GeM Data API — Safe Additive Migration
-- Preserves all existing data; never drops tables or uses CASCADE.

alter table public.tenders
  add column if not exists pipeline_state text not null default 'DISCOVERED',
  add column if not exists extraction_attempts integer not null default 0,
  add column if not exists last_extracted_at timestamptz,
  add column if not exists evaluation_results jsonb;

create index if not exists idx_tenders_pipeline_state on public.tenders (pipeline_state);
create index if not exists idx_tenders_source_ext on public.tenders (source, external_id);

alter table public.tender_documents
  add column if not exists file_hash text,
  add column if not exists content_type text,
  add column if not exists file_size integer,
  add column if not exists page_count integer;
