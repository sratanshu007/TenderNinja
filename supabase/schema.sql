-- TenderNinja — Pure PostgreSQL Data Storage & Storage Bucket Schema
-- Used ONLY for storing records and Storage objects.
-- All authentication, scraping, matching, notifications, payments, and support logic
-- run in the TenderNinja Backend.

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ---------- Profiles (Backend Auth) ----------
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  role text not null default 'msme' check (role in ('msme', 'consultant', 'admin')),
  full_name text,
  phone text unique,
  language text not null default 'hi',
  onboarded boolean not null default false,
  firm_name text,
  firm_email text,
  firm_phone text,
  firm_city text,
  firm_gstin text,
  trial_keyword_changes_used integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.otp_challenges (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  otp_hash text not null,
  attempts integer not null default 0,
  resend_count integer not null default 0,
  last_sent_at timestamptz not null default now(),
  expires_at timestamptz not null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_otp_challenges_phone on public.otp_challenges (phone, created_at desc);

create table if not exists public.user_sessions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  refresh_token_hash text not null,
  device_info text,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_user_sessions_profile on public.user_sessions (profile_id);

-- ---------- Businesses & Documents ----------
create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  name text not null,
  keywords text[] not null default '{}',
  exclude_words text[] not null default '{}',
  sources text[] not null default '{GEM}',
  max_value_lakh numeric,
  turnover_lakh numeric,
  experience_years numeric,
  is_mse boolean not null default false,
  is_startup boolean not null default false,
  notes text,
  active boolean not null default true,
  legal_name text,
  firm_type text,
  gstin text,
  pan text,
  udyam text,
  cin text,
  gem_seller_id text,
  dpiit_number text,
  msme_category text,
  owner_category text,
  established_year integer,
  employees integer,
  contact_person text,
  designation text,
  email text,
  phone_alt text,
  address text,
  city text,
  district text,
  state text,
  pincode text,
  turnover_y1 numeric,
  turnover_y2 numeric,
  turnover_y3 numeric,
  net_worth_lakh numeric,
  business_types text[] not null default '{}',
  products text,
  certifications text[] not null default '{}',
  past_orders jsonb not null default '[]'::jsonb,
  bank_name text,
  ifsc text,
  preferred_states text[] not null default '{}',
  client_alerts boolean not null default false,
  report_token text,
  last_matched_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_businesses_owner on public.businesses (owner_id);
create index if not exists idx_businesses_user on public.businesses (user_id);

create table if not exists public.business_documents (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  doc_type text not null,
  doc_number text,
  valid_till date,
  file_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, doc_type)
);

-- ---------- Tenders & Matches ----------
create table if not exists public.tenders (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('GEM', 'UP', 'CPPP', 'MANUAL')),
  external_id text not null,
  title text not null,
  ministry text,
  department text,
  organisation text,
  location text,
  quantity text,
  start_date timestamptz,
  end_date timestamptz,
  prev_end_date timestamptz,
  corrigendum_at timestamptz,
  est_value numeric,
  emd numeric,
  turnover_req_lakh numeric,
  experience_req_years numeric,
  mse_exemption boolean,
  startup_exemption boolean,
  mse_preference boolean,
  doc_url text,
  link text,
  summary_hi text,
  summary_en text,
  documents text[],
  keywords_hit text[] not null default '{}',
  enriched_at timestamptz,
  enrich_attempts integer not null default 0,
  raw jsonb,
  pdf_text text,
  extraction_meta jsonb,
  extraction_status text default 'pending',
  ocr_confidence numeric,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, external_id)
);
create index if not exists idx_tenders_end_date on public.tenders (end_date);
create index if not exists idx_tenders_created_at on public.tenders (created_at desc);
create index if not exists idx_tenders_title_trgm on public.tenders using gin (title gin_trgm_ops);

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


create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  tender_id uuid not null references public.tenders(id) on delete cascade,
  verdict text not null check (verdict in ('eligible', 'maybe', 'not_eligible')),
  score integer not null default 50,
  reason_hi text,
  reason_en text,
  status text not null default 'new' check (status in ('new', 'interested', 'applied', 'skipped', 'won', 'lost')),
  feedback integer not null default 0 check (feedback in (-1, 0, 1)),
  note text,
  eligibility_breakdown jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, tender_id)
);
create index if not exists idx_matches_business_score on public.matches (business_id, score desc);

-- ---------- Billing & Plans (Razorpay) ----------
create table if not exists public.plans (
  code text primary key,
  tier text not null,
  name_hi text not null,
  name_en text not null,
  price_inr integer not null,
  billing text not null check (billing in ('monthly', 'yearly')),
  client_limit integer not null default 1,
  keyword_limit integer not null default 5,
  feat_summary boolean not null default true,
  feat_score boolean not null default true,
  feat_corrigendum boolean not null default true,
  razorpay_plan_id text,
  active boolean not null default true,
  sort integer not null default 0
);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  tier text not null,
  status text not null default 'trialing',
  plan_code text,
  razorpay_subscription_id text unique,
  current_period_end timestamptz not null,
  client_limit integer not null default 1,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_subscriptions_profile on public.subscriptions (profile_id, current_period_end desc);

create table if not exists public.webhook_events (
  event_id text primary key,
  source text not null default 'razorpay',
  payload jsonb,
  processed_at timestamptz not null default now()
);

-- ---------- Services & In-App Support ----------
create table if not exists public.services (
  code text primary key,
  name_hi text not null,
  name_en text not null,
  desc_hi text,
  desc_en text,
  price_min integer,
  price_max integer,
  unit_hi text,
  unit_en text,
  icon text not null default 'briefcase-outline',
  needs_tender boolean not null default false,
  active boolean not null default true,
  sort integer not null default 0
);

create table if not exists public.service_requests (
  id uuid primary key default gen_random_uuid(),
  service_code text not null references public.services(code),
  business_id uuid not null references public.businesses(id) on delete cascade,
  tender_id uuid references public.tenders(id) on delete set null,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'new' check (status in ('new', 'contacted', 'in_progress', 'done', 'cancelled')),
  quoted_inr integer,
  customer_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.support_requests (
  id uuid primary key default gen_random_uuid(),
  ticket_number text unique,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete set null,
  conversation_id uuid,
  subject text not null,
  message text not null,
  category text not null default 'Other',
  priority text not null default 'Normal' check (priority in ('Low', 'Normal', 'High', 'Critical')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'waiting_for_user', 'escalated', 'resolved', 'closed')),
  assigned_admin_id uuid references public.profiles(id) on delete set null,
  resolution text,
  admin_note text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_support_requests_profile on public.support_requests (profile_id, created_at desc);
create index if not exists idx_support_requests_status on public.support_requests (status, priority, created_at desc);

create table if not exists public.support_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete set null,
  subject text not null default 'TenderNinja Support',
  status text not null default 'open' check (status in ('open', 'escalated', 'resolved', 'closed')),
  language text not null default 'hinglish',
  assigned_admin_id uuid references public.profiles(id) on delete set null,
  escalated_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_support_conversations_user on public.support_conversations (user_id, updated_at desc);

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.support_conversations(id) on delete cascade,
  sender_type text not null check (sender_type in ('user', 'ai', 'admin', 'system')),
  sender_id uuid,
  message text not null,
  message_type text not null default 'text',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_support_messages_conv on public.support_messages (conversation_id, created_at asc);

create table if not exists public.support_knowledge_articles (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  title_hi text not null,
  title_en text not null,
  content_hi text not null,
  content_en text not null,
  keywords text[] not null default '{}',
  source_ref text not null default 'TenderNinja Docs',
  status text not null default 'published' check (status in ('draft', 'published', 'archived')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.support_ticket_events (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_requests(id) on delete cascade,
  actor_id uuid,
  actor_role text not null default 'system',
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_support_ticket_events_ticket on public.support_ticket_events (ticket_id, created_at asc);

create table if not exists public.support_feedback (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references public.support_messages(id) on delete cascade,
  conversation_id uuid references public.support_conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  rating integer not null check (rating in (-1, 1)),
  comment text,
  created_at timestamptz not null default now()
);

-- ---------- Notifications (FCM + In-App) ----------
create table if not exists public.push_tokens (
  token text primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.profiles(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  type text not null,
  channel text not null default 'push',
  status text not null default 'sent',
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_notifications_profile on public.notifications (profile_id, created_at desc);

-- ---------- Scraper Health & Settings ----------
create table if not exists public.tender_sources_health (
  source_code text primary key,
  display_name text not null,
  enabled boolean not null default true,
  last_status text,
  last_fetch_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  tenders_fetched_last integer not null default 0,
  updated_at timestamptz not null default now()
);

insert into public.tender_sources_health (source_code, display_name, enabled)
values
  ('GEM', 'Government e-Marketplace (GeM)', true),
  ('UP', 'UP e-Tender (NIC GePNIC)', false),
  ('CPPP', 'CPPP / eProcure', false)
on conflict (source_code) do nothing;

create table if not exists public.run_logs (
  id uuid primary key default gen_random_uuid(),
  job text,
  portal text,
  status text,
  started_at timestamptz default now(),
  finished_at timestamptz,
  stats jsonb not null default '{}'::jsonb,
  errors text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_run_logs_job_finished on public.run_logs (job, finished_at desc);

create table if not exists public.job_locks (
  job_name text primary key,
  locked_until timestamptz not null default now(),
  locked_by text,
  updated_at timestamptz not null default now()
);

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null default 'null'::jsonb,
  updated_at timestamptz not null default now()
);

-- ---------- Storage Bucket (Private Documents) ----------
insert into storage.buckets (id, name, public)
values ('documents', 'documents', false)
on conflict (id) do nothing;

-- GeM bid PDFs, kept after the first download (backend pdfCache.ts)
insert into storage.buckets (id, name, public)
values ('tender-pdfs', 'tender-pdfs', false)
on conflict (id) do nothing;
