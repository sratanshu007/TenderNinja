-- TenderNinja: daily GeM fetch + PDF cache + working cron locks. Safe to run more than once.
-- Run in Supabase SQL editor (or psql) on the existing database.

-- 1. Cron job locks (backend/src/scheduler/cron.ts). Without this table every scheduled job failed silently.
create table if not exists public.job_locks (
  job_name text primary key,
  locked_until timestamptz not null default now(),
  locked_by text,
  updated_at timestamptz not null default now()
);

-- 2. run_logs: columns the backend writes and the admin pages read (job, started_at, finished_at, stats, errors)
alter table public.run_logs
  add column if not exists job text,
  add column if not exists started_at timestamptz default now(),
  add column if not exists finished_at timestamptz,
  add column if not exists stats jsonb not null default '{}'::jsonb,
  add column if not exists errors text;
alter table public.run_logs alter column portal drop not null;
alter table public.run_logs alter column status drop not null;
create index if not exists idx_run_logs_job_finished on public.run_logs (job, finished_at desc);

-- 3. Private bucket that keeps every GeM bid PDF after its first download
insert into storage.buckets (id, name, public)
values ('tender-pdfs', 'tender-pdfs', false)
on conflict (id) do nothing;

-- 4. Tables used by /api/gem/bid/:bidNumber/documents and /corrigenda (were missing from schema.sql)
create table if not exists public.tender_documents (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  doc_type text not null default 'bid_pdf',
  url text,
  storage_path text,
  status text not null default 'pending',
  file_hash text,
  content_type text,
  file_size integer,
  page_count integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_tender_documents_tender on public.tender_documents (tender_id);

create table if not exists public.tender_corrigenda (
  id uuid primary key default gen_random_uuid(),
  tender_id uuid not null references public.tenders(id) on delete cascade,
  published_at timestamptz,
  summary text,
  doc_url text,
  created_at timestamptz not null default now()
);
create index if not exists idx_tender_corrigenda_tender on public.tender_corrigenda (tender_id);

alter table public.tender_documents enable row level security;
alter table public.tender_corrigenda enable row level security;
alter table public.job_locks enable row level security;
