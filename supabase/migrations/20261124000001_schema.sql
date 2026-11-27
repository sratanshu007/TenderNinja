-- =====================================================================
-- TenderNinja — Phase 1 MVP schema
-- =====================================================================
create extension if not exists pg_trgm;

-- ---------- Profiles (har login user) ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'msme' check (role in ('msme','consultant','admin')),
  full_name text,
  phone text,
  language text not null default 'hi' check (language in ('hi','en')),
  onboarded boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------- Plans ----------
create table public.plans (
  code text primary key,                       -- basic_m, basic_y, pro_m, pro_y, consultant_m, consultant_plus_m
  tier text not null check (tier in ('basic','pro','consultant','consultant_plus')),
  name_hi text not null,
  name_en text not null,
  price_inr integer not null,
  billing text not null check (billing in ('monthly','yearly')),
  client_limit integer not null default 1,
  razorpay_plan_id text,                       -- Razorpay dashboard me plan bana ke yahan daalein
  features_hi text[] not null default '{}',
  features_en text[] not null default '{}',
  sort integer not null default 0,
  active boolean not null default true
);

-- ---------- Subscriptions ----------
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  plan_code text references public.plans(code),
  tier text not null default 'trial' check (tier in ('trial','basic','pro','consultant','consultant_plus')),
  status text not null default 'trialing' check (status in ('trialing','created','active','past_due','cancelled','expired')),
  current_period_end timestamptz not null default now() + interval '3 days',
  client_limit integer not null default 1,
  razorpay_subscription_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.subscriptions (profile_id, created_at desc);

-- ---------- Businesses (MSME ka profile; consultant ke clients) ----------
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade, -- jo manage karta hai
  user_id uuid references public.profiles(id) on delete set null,          -- client ka apna login (optional)
  name text not null,
  whatsapp text,                                  -- 91XXXXXXXXXX
  keywords text[] not null default '{}',
  exclude_words text[] not null default '{}',
  sources text[] not null default '{GEM,UP}',
  districts text[] not null default '{}',
  max_value_lakh numeric,
  turnover_lakh numeric,
  experience_years numeric,
  is_mse boolean not null default true,
  is_startup boolean not null default false,
  whatsapp_alerts boolean not null default true,
  notes text,
  active boolean not null default true,
  last_matched_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.businesses (owner_id);
create index on public.businesses (user_id);

-- ---------- Tenders ----------
create table public.tenders (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('GEM','UP','CPPP','MANUAL')),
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
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, external_id)
);
create index on public.tenders (end_date);
create index on public.tenders (created_at desc);
create index tenders_title_trgm on public.tenders using gin (title gin_trgm_ops);

-- ---------- Matches (business x tender) ----------
create table public.matches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  tender_id uuid not null references public.tenders(id) on delete cascade,
  verdict text not null check (verdict in ('eligible','maybe','not_eligible')),
  score integer not null default 50,
  reason_hi text,
  reason_en text,
  status text not null default 'new' check (status in ('new','interested','applied','skipped','won','lost')),
  feedback smallint not null default 0 check (feedback in (-1,0,1)),
  notified_at timestamptz,
  reminded_at timestamptz,
  corrigendum_notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, tender_id)
);
create index on public.matches (business_id, created_at desc);
create index on public.matches (status);

-- ---------- Bid Seva ----------
create table public.bid_seva_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  tender_id uuid not null references public.tenders(id) on delete cascade,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'new' check (status in ('new','assigned','in_progress','submitted','closed','cancelled')),
  assigned_to text,
  fee_inr integer,
  customer_note text,
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- Notifications, push tokens, run logs ----------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete cascade,
  profile_id uuid references public.profiles(id) on delete cascade,
  type text not null check (type in ('digest','reminder','corrigendum','broadcast','otp')),
  channel text not null check (channel in ('whatsapp','push')),
  status text not null default 'sent' check (status in ('sent','failed')),
  payload jsonb,
  error text,
  created_at timestamptz not null default now()
);
create index on public.notifications (created_at desc);

create table public.push_tokens (
  token text primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.run_logs (
  id bigserial primary key,
  job text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  stats jsonb,
  errors text
);
create index on public.run_logs (job, started_at desc);

-- =====================================================================
-- Helper functions
-- =====================================================================
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.can_access_business(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.businesses
                 where id = b and (owner_id = auth.uid() or user_id = auth.uid()));
$$;

-- Profile ka "chalu" subscription: pehle jo active hai (sabse lamba), warna sabse naya
create or replace function public.current_subscription(p uuid)
returns public.subscriptions
language sql stable security definer set search_path = public as $$
  select * from public.subscriptions where profile_id = p
    and (p = auth.uid() or auth.uid() is null or public.is_admin())
  order by (status in ('trialing','active','past_due','cancelled') and current_period_end > now()) desc,
           (tier <> 'trial') desc, current_period_end desc, created_at desc
  limit 1;
$$;

-- Kya is profile ka plan chalu hai?
create or replace function public.has_active_access(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.subscriptions s where s.profile_id = p
                 and (p = auth.uid() or auth.uid() is null or public.is_admin())
                 and s.status in ('trialing','active','past_due','cancelled') and s.current_period_end > now());
$$;

-- Jobs ka chhota state store (cursor waghaira)
create table public.job_state (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.job_state enable row level security;

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

create trigger t_tenders_upd before update on public.tenders for each row execute function public.touch_updated_at();
create trigger t_matches_upd before update on public.matches for each row execute function public.touch_updated_at();
create trigger t_bidseva_upd before update on public.bid_seva_requests for each row execute function public.touch_updated_at();
create trigger t_subs_upd before update on public.subscriptions for each row execute function public.touch_updated_at();

-- Naya user → profile + 3 din ka trial
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, phone) values (new.id, new.phone) on conflict do nothing;
  insert into public.subscriptions (profile_id, tier, status, current_period_end, client_limit)
  values (new.id, 'trial', 'trialing', now() + interval '3 days', 1);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- Role consultant chuna to trial me 10 clients
create or replace function public.on_role_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role = 'consultant' and old.role is distinct from 'consultant' then
    update public.subscriptions set client_limit = greatest(client_limit, 10)
    where profile_id = new.id and tier = 'trial';
  end if;
  return new;
end $$;
create trigger t_profile_role after update of role on public.profiles
for each row execute function public.on_role_change();

-- User khud ko admin nahi bana sakta
create or replace function public.guard_profile_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role = 'admin' and old.role is distinct from 'admin' and not public.is_admin()
     and current_setting('request.jwt.claim.role', true) is distinct from 'service_role'
     and auth.uid() is not null then
    raise exception 'Admin role sirf admin de sakta hai';
  end if;
  return new;
end $$;
create trigger t_profile_guard before update of role on public.profiles
for each row execute function public.guard_profile_role();

-- Client limit (plan ke hisaab se)
create or replace function public.enforce_client_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int; cnt int;
begin
  select coalesce((select max(client_limit) from public.subscriptions where profile_id = new.owner_id
                   and status in ('trialing','active','past_due','cancelled') and current_period_end > now()), 1) into lim;
  select count(*) into cnt from public.businesses where owner_id = new.owner_id and active;
  if cnt >= lim and not public.is_admin() and auth.uid() is not null then
    raise exception 'CLIENT_LIMIT: Aapke plan me % business/client tak allowed hain', lim;
  end if;
  return new;
end $$;
create trigger t_business_limit before insert on public.businesses
for each row execute function public.enforce_client_limit();

-- Jobs ke liye: active businesses jinka plan chalu hai
create or replace function public.active_businesses()
returns setof public.businesses
language sql stable security definer set search_path = public as $$
  select b.* from public.businesses b where b.active and public.has_active_access(b.owner_id);
$$;
revoke execute on function public.active_businesses() from public, anon, authenticated;
grant execute on function public.active_businesses() to service_role;

-- App ke liye: mera chalu plan
create or replace function public.my_subscription()
returns public.subscriptions
language sql stable security definer set search_path = public as $$
  select * from public.current_subscription(auth.uid());
$$;

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.profiles enable row level security;
alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.businesses enable row level security;
alter table public.tenders enable row level security;
alter table public.matches enable row level security;
alter table public.bid_seva_requests enable row level security;
alter table public.notifications enable row level security;
alter table public.push_tokens enable row level security;
alter table public.run_logs enable row level security;

-- profiles
create policy p_profiles_self_sel on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy p_profiles_self_upd on public.profiles for update using (id = auth.uid() or public.is_admin());

-- plans: sab padh sakte hain, admin badal sakta hai
create policy p_plans_read on public.plans for select using (true);
create policy p_plans_admin on public.plans for all using (public.is_admin()) with check (public.is_admin());

-- subscriptions: apna padho; likhna sirf server/admin
create policy p_subs_read on public.subscriptions for select using (profile_id = auth.uid() or public.is_admin());
create policy p_subs_admin on public.subscriptions for all using (public.is_admin()) with check (public.is_admin());

-- businesses
create policy p_biz_read on public.businesses for select
  using (owner_id = auth.uid() or user_id = auth.uid() or public.is_admin());
create policy p_biz_insert on public.businesses for insert
  with check (owner_id = auth.uid() or public.is_admin());
create policy p_biz_update on public.businesses for update
  using (owner_id = auth.uid() or user_id = auth.uid() or public.is_admin());
create policy p_biz_delete on public.businesses for delete
  using (owner_id = auth.uid() or public.is_admin());

-- tenders: login wale padh sakte hain; admin likh sakta hai (manual tenders)
create policy p_tenders_read on public.tenders for select using (auth.role() = 'authenticated');
create policy p_tenders_admin on public.tenders for all using (public.is_admin()) with check (public.is_admin());

-- matches: apne business ke; user status/feedback badal sakta hai
create policy p_match_read on public.matches for select using (public.can_access_business(business_id) or public.is_admin());
create policy p_match_update on public.matches for update using (public.can_access_business(business_id) or public.is_admin());

-- bid seva
create policy p_bs_read on public.bid_seva_requests for select using (public.can_access_business(business_id) or public.is_admin());
create policy p_bs_insert on public.bid_seva_requests for insert
  with check (requested_by = auth.uid() and public.can_access_business(business_id));
create policy p_bs_admin on public.bid_seva_requests for update using (public.is_admin());

-- notifications, run logs: admin
create policy p_notif_admin on public.notifications for select using (public.is_admin());
create policy p_runs_admin on public.run_logs for select using (public.is_admin());

-- push tokens: apne
create policy p_push_own on public.push_tokens for all using (profile_id = auth.uid()) with check (profile_id = auth.uid());

-- User sirf matches ke status/feedback columns badle (baaki columns lock)
revoke update on public.matches from authenticated;
grant update (status, feedback) on public.matches to authenticated;
-- profile me role/name/language/onboarded hi badle
revoke update on public.profiles from authenticated;
grant update (role, full_name, language, onboarded) on public.profiles to authenticated;
