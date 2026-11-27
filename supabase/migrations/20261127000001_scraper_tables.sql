-- =====================================================================
-- TenderNinja — Python Scraper Tracking Tables (Postgres / Supabase)
-- =====================================================================

create table if not exists public.tender_sources (
  id serial primary key,
  code text unique not null,
  name text not null,
  base_url text not null,
  enabled boolean not null default true,
  rate_limit_seconds double precision not null default 1.0,
  last_scraped_at timestamptz
);

create table if not exists public.tender_documents (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  document_url text not null,
  document_name text,
  content_hash text,
  extracted_text text,
  downloaded_at timestamptz not null default now()
);
create index if not exists tender_documents_tender on public.tender_documents (tender_id);

create table if not exists public.tender_corrigenda (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  change_type text not null,
  field_name text not null,
  old_value text,
  new_value text,
  corrigendum_url text,
  detected_at timestamptz not null default now()
);
create index if not exists tender_corrigenda_tender on public.tender_corrigenda (tender_id, detected_at desc);

create table if not exists public.scrape_jobs (
  id uuid primary key default gen_random_uuid(),
  job_name text not null,
  source_portal text not null,
  status text not null default 'running',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  tenders_found integer not null default 0,
  tenders_new integer not null default 0,
  tenders_updated integer not null default 0,
  corrigenda_found integer not null default 0,
  errors_count integer not null default 0
);

create table if not exists public.scrape_logs (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.scrape_jobs(id) on delete set null,
  source_portal text not null,
  level text not null,
  event_type text not null,
  tender_external_id text,
  message text not null,
  created_at timestamptz not null default now()
);
create index if not exists scrape_logs_created on public.scrape_logs (created_at desc);

alter table public.tender_sources enable row level security;
alter table public.tender_documents enable row level security;
alter table public.tender_corrigenda enable row level security;
alter table public.scrape_jobs enable row level security;
alter table public.scrape_logs enable row level security;

create policy p_tsrc_read on public.tender_sources for select using (auth.role() = 'authenticated');
create policy p_tdoc_admin on public.tender_documents for select using (public.is_admin());
create policy p_tcorr_read on public.tender_corrigenda for select using (auth.role() = 'authenticated');
create policy p_sjobs_admin on public.scrape_jobs for select using (public.is_admin());
create policy p_slogs_admin on public.scrape_logs for select using (public.is_admin());
