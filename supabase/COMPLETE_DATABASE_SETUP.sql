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
  channel text not null check (channel in ('sms','push')),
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

-- notifications (in-app notification centre + admin), run logs (admin)
create policy p_notif_read on public.notifications for select
  using (profile_id = auth.uid() or public.can_access_business(business_id) or public.is_admin());
grant select on public.notifications to authenticated;
create policy p_runs_admin on public.run_logs for select using (public.is_admin());

-- push tokens: apne
create policy p_push_own on public.push_tokens for all using (profile_id = auth.uid()) with check (profile_id = auth.uid());

-- User sirf matches ke status/feedback columns badle (baaki columns lock)
revoke update on public.matches from authenticated;
grant update (status, feedback) on public.matches to authenticated;
-- profile me role/name/language/onboarded hi badle
revoke update on public.profiles from authenticated;
grant update (role, full_name, language, onboarded) on public.profiles to authenticated;
-- Admin dashboard ke liye views (sirf admin ko data dikhega, RLS base tables se)
create or replace view public.admin_customer_overview
with (security_invoker = true) as
select
  p.id, p.full_name, p.phone, p.role, p.language, p.created_at,
  s.tier, s.status as sub_status, s.current_period_end, s.client_limit, s.plan_code,
  (select count(*) from public.businesses b where b.owner_id = p.id) as business_count,
  (select count(*) from public.matches m join public.businesses b on b.id = m.business_id where b.owner_id = p.id) as match_count
from public.profiles p
left join lateral (select * from public.current_subscription(p.id)) s on true;

-- Admin action: plan / trial badlo
create or replace function public.admin_set_subscription(p uuid, p_tier text, p_days int, p_client_limit int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Sirf admin'; end if;
  insert into public.subscriptions (profile_id, tier, status, current_period_end, client_limit)
  values (p, p_tier, case when p_tier = 'trial' then 'trialing' else 'active' end,
          now() + make_interval(days => p_days), p_client_limit);
end $$;

-- Dashboard numbers ek call me
create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_admin() then raise exception 'Sirf admin'; end if;
  with latest as (
    select s.* from public.profiles p cross join lateral public.current_subscription(p.id) s
    where s.id is not null
  )
  select jsonb_build_object(
    'users', (select count(*) from public.profiles where role <> 'admin'),
    'consultants', (select count(*) from public.profiles where role = 'consultant'),
    'trial', (select count(*) from latest where tier = 'trial' and current_period_end > now()),
    'paid', (select count(*) from latest where tier <> 'trial' and status = 'active' and current_period_end > now()),
    'mrr', (select coalesce(sum(case when pl.billing = 'yearly' then pl.price_inr / 12 else pl.price_inr end), 0)
            from latest l join public.plans pl on pl.code = l.plan_code
            where l.status = 'active' and l.current_period_end > now()),
    'tenders_today', (select count(*) from public.tenders where created_at > now() - interval '1 day'),
    'matches_today', (select count(*) from public.matches where created_at > now() - interval '1 day'),
    'alerts_today', (select count(*) from public.notifications where created_at > now() - interval '1 day' and status = 'sent'),
    'services_open', (select count(*) from public.service_requests where status in ('new','contacted','in_progress')),
    'feedback_up', (select count(*) from public.matches where feedback = 1),
    'feedback_down', (select count(*) from public.matches where feedback = -1)
  ) into r;
  return r;
end $$;
-- Kharcha bachane wale badlaav
-- 1) Dopahar ka digest sirf app push se: alag se yaad rakhna ki push gaya ya nahi
alter table public.matches add column if not exists pushed_at timestamptz;

-- 2) PDF summary OpenAI Batch API se (50% sasta): PDF ka text tab tak yahan rukta hai
alter table public.tenders add column if not exists pdf_text text;
create index if not exists tenders_pending_summary on public.tenders (created_at)
  where pdf_text is not null and summary_hi is null;
-- =====================================================================
-- TenderNinja — Plan restrictions, settings, Razorpay autopay (web), Play Store compliance
-- =====================================================================

-- ---------- 1. Plan ke features / limits (admin panel se badle ja sakte hain) ----------
alter table public.plans
  add column if not exists keyword_limit integer not null default 5,
  add column if not exists feat_summary boolean not null default false,
  add column if not exists feat_score boolean not null default false,
  add column if not exists feat_corrigendum boolean not null default false;

update public.plans set keyword_limit = 5, feat_summary = false, feat_score = false, feat_corrigendum = false where tier = 'basic';
update public.plans set keyword_limit = 25, feat_summary = true, feat_score = true, feat_corrigendum = true
  where tier in ('pro', 'consultant', 'consultant_plus');

-- ---------- 2. App settings (admin panel → Settings) ----------
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  is_public boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
create policy p_settings_read on public.app_settings for select using (is_public or public.is_admin());
create policy p_settings_admin on public.app_settings for all using (public.is_admin()) with check (public.is_admin());

insert into public.app_settings (key, value, is_public) values
  ('trial_days', '3', false),
  ('trial_features', '{"keyword_limit": 3, "summary": true, "score": true, "corrigendum": true}', false),
  ('gst_percent', '18', true),
  ('web_base_url', '"https://tenderninja.in"', true),
  ('min_app_version', '"1.0.0"', true),
  ('maintenance_message', 'null', true),
  ('company', '{"name": "Deific Enterprises (Deific Digital)", "address": "8th floor, STPI, UPSID Complex, Kanpur, UP-208024", "email": "hello@deificdigital.com", "phone": "+91 9250119045"}', true)
on conflict (key) do nothing;

create or replace function public.setting(k text) returns jsonb
language sql stable security definer set search_path = public as $$
  select value from public.app_settings where key = k;
$$;

-- Trial ke din settings se
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare d int := coalesce((public.setting('trial_days'))::text::int, 3);
begin
  insert into public.profiles (id, phone) values (new.id, new.phone) on conflict do nothing;
  insert into public.subscriptions (profile_id, tier, status, current_period_end, client_limit)
  values (new.id, 'trial', 'trialing', now() + make_interval(days => d), 1);
  return new;
end $$;

-- ---------- 3. Subscription status: 'authenticated' = autopay laga, pehla charge trial ke baad ----------
alter table public.subscriptions drop constraint if exists subscriptions_status_check;
alter table public.subscriptions add constraint subscriptions_status_check
  check (status in ('trialing','created','authenticated','active','past_due','cancelled','expired'));
alter table public.subscriptions add column if not exists cancel_at_period_end boolean not null default false;

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('digest','reminder','corrigendum','broadcast','otp','billing'));

-- ---------- 4. Internal helpers (bina auth guard ke; sirf server/trigger ke liye) ----------
create or replace function public._sub(p uuid) returns public.subscriptions
language sql stable security definer set search_path = public as $$
  select * from public.subscriptions where profile_id = p
  order by (status in ('trialing','active','past_due','cancelled') and current_period_end > now()) desc,
           (tier <> 'trial') desc, current_period_end desc, created_at desc
  limit 1;
$$;

-- 'authenticated' = autopay laga, pehla charge aane wala: trial ke baad 1 din ki grace (charge me der ho to access na ruke)
create or replace function public._access(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.subscriptions s where s.profile_id = p
                 and s.status in ('trialing','active','past_due','cancelled','authenticated') and s.current_period_end > now());
$$;

/** Profile ke plan ke hisaab se features (restrictions yahin se lagti hain) */
create or replace function public.features_of(p uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s public.subscriptions;
  pl public.plans;
  tf jsonb := coalesce(public.setting('trial_features'), '{}'::jsonb);
  live boolean := public._access(p);
  autopay public.subscriptions;
  f jsonb;
begin
  s := public._sub(p);
  select * into autopay from public.subscriptions
    where profile_id = p and razorpay_subscription_id is not null and status in ('authenticated','active','past_due')
    order by created_at desc limit 1;
  if s.id is null then
    return jsonb_build_object('active', false, 'tier', null);
  end if;
  if s.tier = 'trial' then
    f := jsonb_build_object(
      'keyword_limit', coalesce((tf->>'keyword_limit')::int, 3),
      'summary', coalesce((tf->>'summary')::boolean, true),
      'score', coalesce((tf->>'score')::boolean, true),
      'corrigendum', coalesce((tf->>'corrigendum')::boolean, true));
  else
    select * into pl from public.plans where code = s.plan_code;
    if pl.code is null then
      select * into pl from public.plans where tier = s.tier order by sort limit 1;
    end if;
    f := jsonb_build_object(
      'keyword_limit', coalesce(pl.keyword_limit, 5),
      'summary', coalesce(pl.feat_summary, false),
      'score', coalesce(pl.feat_score, false),
      'corrigendum', coalesce(pl.feat_corrigendum, false));
  end if;
  return f || jsonb_build_object(
    'active', live,
    'tier', s.tier,
    'status', s.status,
    'plan_code', s.plan_code,
    'ends_at', s.current_period_end,
    'client_limit', s.client_limit,
    'autopay', autopay.id is not null,
    'autopay_status', autopay.status,
    'autopay_plan', autopay.plan_code,
    'cancel_at_period_end', coalesce(autopay.cancel_at_period_end, false)
  );
end $$;
revoke execute on function public.features_of(uuid) from public, anon, authenticated;
revoke execute on function public._sub(uuid) from public, anon, authenticated;
revoke execute on function public._access(uuid) from public, anon, authenticated;
grant execute on function public.features_of(uuid) to service_role;
grant execute on function public._sub(uuid) to service_role;
grant execute on function public._access(uuid) to service_role;

create or replace function public.my_features() returns jsonb
language sql stable security definer set search_path = public as $$
  select public.features_of(auth.uid());
$$;

-- ---------- 5. Keyword limit (plan ke hisaab se) ----------
create or replace function public.enforce_keyword_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int;
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  lim := coalesce((public.features_of(new.owner_id)->>'keyword_limit')::int, 5);
  if coalesce(cardinality(new.keywords), 0) > lim then
    raise exception 'KEYWORD_LIMIT:%', lim;
  end if;
  return new;
end $$;
drop trigger if exists t_business_keywords on public.businesses;
create trigger t_business_keywords before insert or update of keywords on public.businesses
for each row execute function public.enforce_keyword_limit();

-- ---------- 6. Jobs: sirf chalu plan + client limit ke andar wale businesses ----------
create or replace function public.active_businesses()
returns setof public.businesses
language sql stable security definer set search_path = public as $$
  select b.* from public.businesses b
  where b.active and public._access(b.owner_id)
    and (select count(*) from public.businesses b2
         where b2.owner_id = b.owner_id and b2.active
           and (b2.created_at, b2.id) < (b.created_at, b.id))
        < coalesce((select max(client_limit) from public.subscriptions s
                    where s.profile_id = b.owner_id and s.status in ('trialing','active','past_due','cancelled','authenticated')
                      and s.current_period_end > now()), 1);
$$;
revoke execute on function public.active_businesses() from public, anon, authenticated;
grant execute on function public.active_businesses() to service_role;

-- ---------- 7. Pro content ki suraksha: summary sirf RPC se, plan check ke baad ----------
revoke select on public.tenders from authenticated;
grant select (id, source, external_id, title, ministry, department, organisation, location, quantity,
  start_date, end_date, prev_end_date, corrigendum_at, est_value, emd, turnover_req_lakh, experience_req_years,
  mse_exemption, startup_exemption, mse_preference, doc_url, link, keywords_hit, enriched_at, created_at, updated_at)
  on public.tenders to authenticated;

create or replace function public._match_json(m public.matches, t public.tenders, f jsonb) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'id', m.id, 'business_id', m.business_id, 'verdict', m.verdict,
    'score', case when (f->>'score')::boolean then m.score else null end,
    'reason_hi', m.reason_hi, 'reason_en', m.reason_en, 'status', m.status, 'feedback', m.feedback,
    'created_at', m.created_at,
    'tenders', jsonb_build_object(
      'id', t.id, 'source', t.source, 'external_id', t.external_id, 'title', t.title, 'ministry', t.ministry,
      'department', t.department, 'organisation', t.organisation, 'location', t.location, 'quantity', t.quantity,
      'end_date', t.end_date, 'prev_end_date', t.prev_end_date, 'corrigendum_at', t.corrigendum_at,
      'est_value', t.est_value, 'emd', t.emd, 'turnover_req_lakh', t.turnover_req_lakh,
      'experience_req_years', t.experience_req_years, 'mse_exemption', t.mse_exemption,
      'startup_exemption', t.startup_exemption, 'mse_preference', t.mse_preference, 'link', t.link,
      'summary_hi', case when (f->>'summary')::boolean then t.summary_hi else null end,
      'summary_en', case when (f->>'summary')::boolean then t.summary_en else null end,
      'documents', case when (f->>'summary')::boolean then to_jsonb(t.documents) else null end));
$$;

/** App feed: plan check ke saath. p_statuses null = naye/khule tenders */
create or replace function public.get_feed(p_business uuid, p_statuses text[] default null, p_limit int default 150)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare owner uuid; f jsonb; items jsonb;
begin
  if not public.can_access_business(p_business) then raise exception 'access nahi'; end if;
  select owner_id into owner from public.businesses where id = p_business;
  f := public.features_of(owner);
  if not coalesce((f->>'active')::boolean, false) then
    return jsonb_build_object('features', f, 'items', '[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(public._match_json(x.m, x.t, f) order by x.created_at desc, x.score desc), '[]'::jsonb) into items
  from (
    select m, t, m.created_at, m.score from public.matches m join public.tenders t on t.id = m.tender_id
    where m.business_id = p_business and m.verdict in ('eligible','maybe')
      and (case when p_statuses is null
                then m.status <> 'skipped' and (t.end_date is null or t.end_date > now())
                else m.status = any(p_statuses) end)
    order by m.created_at desc, m.score desc
    limit least(greatest(p_limit, 1), 300)
  ) x;
  return jsonb_build_object('features', f, 'items', items);
end $$;

create or replace function public.get_match(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare m public.matches; t public.tenders; owner uuid; f jsonb;
begin
  select * into m from public.matches where id = p_id;
  if m.id is null or not public.can_access_business(m.business_id) then raise exception 'access nahi'; end if;
  select * into t from public.tenders where id = m.tender_id;
  select owner_id into owner from public.businesses where id = m.business_id;
  f := public.features_of(owner);
  return jsonb_build_object('features', f, 'item', public._match_json(m, t, f));
end $$;

-- ---------- 8. Pay links (bina login ke payment link) ----------
create table if not exists public.pay_links (
  token uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  last_used_at timestamptz
);
create index if not exists pay_links_profile on public.pay_links (profile_id, created_at desc);
alter table public.pay_links enable row level security;   -- sirf server (service role)

-- ---------- 9. Payments + Razorpay events (audit, idempotency) ----------
create table if not exists public.payments (
  id text primary key,                         -- Razorpay payment id
  profile_id uuid references public.profiles(id) on delete set null,
  razorpay_subscription_id text,
  plan_code text,
  amount_inr numeric not null,
  status text not null,
  invoice_id text,
  method text,
  created_at timestamptz not null default now()
);
create index if not exists payments_profile on public.payments (profile_id, created_at desc);
alter table public.payments enable row level security;
create policy p_pay_read on public.payments for select using (profile_id = auth.uid() or public.is_admin());

create table if not exists public.billing_events (
  id text primary key,                         -- x-razorpay-event-id
  event text not null,
  razorpay_subscription_id text,
  payload jsonb,
  created_at timestamptz not null default now()
);
alter table public.billing_events enable row level security;
create policy p_be_admin on public.billing_events for select using (public.is_admin());

-- ---------- 10. Admin stats me autopay ----------
create or replace function public.admin_billing_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Sirf admin'; end if;
  return jsonb_build_object(
    'autopay_active', (select count(*) from public.subscriptions where status = 'active' and razorpay_subscription_id is not null and current_period_end > now()),
    'autopay_waiting', (select count(*) from public.subscriptions where status = 'authenticated'),
    'past_due', (select count(*) from public.subscriptions where status = 'past_due'),
    'collected_30d', (select coalesce(sum(amount_inr), 0) from public.payments where status = 'captured' and created_at > now() - interval '30 days')
  );
end $$;
-- =====================================================================
-- TenderNinja — Regional languages, detailed company profile, documents,
-- services (requests go to admin), consultant tools + client daily report
-- =====================================================================

-- ---------- 1. Regional languages ----------
alter table public.profiles drop constraint if exists profiles_language_check;
alter table public.profiles add constraint profiles_language_check
  check (language in ('hi','en','bn','mr','gu','pa','ta','te','kn','ml','or'));

-- ---------- 2. Consultant firm details (profile) ----------
alter table public.profiles
  add column if not exists firm_name text,
  add column if not exists firm_email text,
  add column if not exists firm_phone text,
  add column if not exists firm_city text,
  add column if not exists firm_gstin text;
grant update (firm_name, firm_email, firm_phone, firm_city, firm_gstin) on public.profiles to authenticated;

-- ---------- 3. Detailed company profile ----------
alter table public.businesses
  add column if not exists legal_name text,
  add column if not exists firm_type text check (firm_type in ('proprietorship','partnership','llp','pvt_ltd','public_ltd','opc','trust_society','other')),
  add column if not exists gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  add column if not exists pan text check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  add column if not exists udyam text check (udyam is null or udyam ~ '^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$'),
  add column if not exists cin text,
  add column if not exists gem_seller_id text,
  add column if not exists dpiit_number text,
  add column if not exists msme_category text check (msme_category in ('micro','small','medium')),
  add column if not exists owner_category text check (owner_category in ('general','sc','st','women','sc_women','st_women')),
  add column if not exists established_year integer check (established_year is null or established_year between 1900 and 2100),
  add column if not exists employees integer check (employees is null or employees >= 0),
  add column if not exists contact_person text,
  add column if not exists designation text,
  add column if not exists email text,
  add column if not exists phone_alt text,
  add column if not exists address text,
  add column if not exists city text,
  add column if not exists district text,
  add column if not exists state text,
  add column if not exists pincode text check (pincode is null or pincode ~ '^[1-9][0-9]{5}$'),
  add column if not exists turnover_y1 numeric,   -- pichla FY (lakh)
  add column if not exists turnover_y2 numeric,
  add column if not exists turnover_y3 numeric,
  add column if not exists net_worth_lakh numeric,
  add column if not exists business_types text[] not null default '{}',   -- manufacturer, oem, reseller, trader, service, contractor
  add column if not exists products text,
  add column if not exists certifications text[] not null default '{}',   -- iso9001, iso14001, bis, nsic, zed, ...
  add column if not exists past_orders jsonb not null default '[]'::jsonb, -- [{buyer, item, value_lakh, year}]
  add column if not exists bank_name text,
  add column if not exists ifsc text check (ifsc is null or ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  add column if not exists preferred_states text[] not null default '{}',
  -- consultant: client ko roz report
  add column if not exists client_alerts boolean not null default false,
  add column if not exists report_token uuid not null default gen_random_uuid(),
  add column if not exists updated_at timestamptz not null default now();
create unique index if not exists businesses_report_token on public.businesses (report_token);

-- 3 saal ka turnover diya ho to matching wala turnover_lakh = average; udyam/msme_category → is_mse
create or replace function public.business_derive() returns trigger
language plpgsql as $$
declare vals numeric[];
begin
  vals := array_remove(array[new.turnover_y1, new.turnover_y2, new.turnover_y3], null);
  if cardinality(vals) > 0 then
    new.turnover_lakh := round((select avg(v) from unnest(vals) v), 2);
  end if;
  if new.msme_category is not null or new.udyam is not null then new.is_mse := true; end if;
  if new.dpiit_number is not null and new.dpiit_number <> '' then new.is_startup := true; end if;
  if new.gstin is not null and new.pan is null then new.pan := substr(new.gstin, 3, 10); end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists t_business_derive on public.businesses;
create trigger t_business_derive before insert or update on public.businesses
for each row execute function public.business_derive();

-- Profile kitna bhara hai (0-100) — app aur consultant dashboard dono me
create or replace function public.profile_completeness(b public.businesses) returns integer
language sql immutable as $$
  select (100 * (
    (b.name is not null)::int + (b.gstin is not null)::int + (b.pan is not null)::int + (b.udyam is not null)::int +
    (b.firm_type is not null)::int + (b.established_year is not null)::int + (b.contact_person is not null)::int +
    (b.email is not null)::int + (b.address is not null)::int + (b.state is not null)::int + (b.pincode is not null)::int +
    (b.turnover_y1 is not null)::int + (b.experience_years is not null)::int + (cardinality(b.keywords) > 0)::int +
    (cardinality(b.business_types) > 0)::int + (b.products is not null)::int + (b.whatsapp is not null)::int +
    (b.max_value_lakh is not null)::int + (b.msme_category is not null)::int + (b.owner_category is not null)::int
  ) / 20)::int;
$$;

-- ---------- 4. Document vault (number + expiry + optional file) ----------
create table if not exists public.business_documents (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  doc_type text not null,            -- gst, pan, udyam, iso, bis, nsic, itr, ca_cert, oem_auth, dsc, trade_license, epf, esic, other
  doc_number text,
  valid_till date,
  file_path text,                    -- storage bucket "documents": <business_id>/<file>
  reminded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, doc_type)
);
alter table public.business_documents enable row level security;
create policy p_docs_all on public.business_documents for all
  using (public.can_access_business(business_id) or public.is_admin())
  with check (public.can_access_business(business_id) or public.is_admin());
create trigger t_docs_upd before update on public.business_documents for each row execute function public.touch_updated_at();

-- ---------- 5. Services catalogue + requests (admin panel me aati hain) ----------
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
alter table public.services enable row level security;
create policy p_services_read on public.services for select using (active or public.is_admin());
create policy p_services_admin on public.services for all using (public.is_admin()) with check (public.is_admin());

insert into public.services (code, name_hi, name_en, desc_hi, desc_en, price_min, price_max, unit_hi, unit_en, icon, needs_tender, sort) values
 ('bid_filing', 'बिड सेवा: टेंडर हम भरेंगे', 'Bid Seva: we file your bid', 'डॉक्युमेंट जांच, तकनीकी और फाइनेंशियल बिड पोर्टल पर अपलोड', 'Document check, technical and financial bid uploaded on the portal', 1599, 2999, 'प्रति टेंडर', 'per tender', 'hand-left-outline', true, 1),
 ('gem_registration', 'GeM सेलर रजिस्ट्रेशन', 'GeM seller registration', 'GeM पर नया अकाउंट, प्रोफ़ाइल और बैंक वेरिफ़िकेशन', 'New GeM account, profile and bank verification', 999, 1999, 'एक बार', 'one time', 'person-add-outline', false, 2),
 ('gem_catalog', 'GeM प्रोडक्ट कैटलॉग लिस्टिंग', 'GeM product catalogue listing', 'प्रोडक्ट/सर्विस GeM पर लिस्ट और अप्रूव कराना', 'List and get products/services approved on GeM', 499, 999, 'प्रति प्रोडक्ट', 'per product', 'pricetags-outline', false, 3),
 ('vendor_assessment', 'GeM वेंडर असेसमेंट (OEM)', 'GeM vendor assessment (OEM)', 'OEM के लिए QCI वेंडर असेसमेंट की तैयारी और फ़ाइलिंग', 'Prepare and file the QCI vendor assessment for OEMs', 2999, 5999, 'एक बार', 'one time', 'shield-checkmark-outline', false, 4),
 ('portal_registration', 'राज्य / CPPP पोर्टल रजिस्ट्रेशन', 'State / CPPP portal registration', 'UP e-Tender, CPPP और दूसरे पोर्टल पर रजिस्ट्रेशन', 'Registration on UP e-Tender, CPPP and other portals', 999, 1999, 'प्रति पोर्टल', 'per portal', 'globe-outline', false, 5),
 ('dsc', 'डिजिटल सिग्नेचर (DSC Class 3)', 'Digital signature (DSC Class 3)', 'टेंडर के लिए Class 3 DSC, 2 साल वैलिडिटी', 'Class 3 DSC for tenders, 2-year validity', 1499, 2499, 'एक बार', 'one time', 'key-outline', false, 6),
 ('udyam_gst', 'Udyam / GST रजिस्ट्रेशन', 'Udyam / GST registration', 'MSME Udyam सर्टिफ़िकेट और GST रजिस्ट्रेशन', 'MSME Udyam certificate and GST registration', 499, 1999, 'एक बार', 'one time', 'document-text-outline', false, 7),
 ('iso_cert', 'ISO / BIS सर्टिफ़िकेशन सहायता', 'ISO / BIS certification help', 'ISO 9001, 14001, BIS आदि के लिए कंसल्टिंग', 'Consulting for ISO 9001, 14001, BIS and more', 4999, 14999, 'प्रति सर्टिफ़िकेट', 'per certificate', 'ribbon-outline', false, 8),
 ('emd_bg', 'EMD / बैंक गारंटी सहायता', 'EMD / bank guarantee help', 'EMD छूट, बैंक गारंटी फ़ॉर्मेट और बैंक से बात', 'EMD exemption, bank guarantee format and bank coordination', 999, 2499, 'प्रति टेंडर', 'per tender', 'cash-outline', true, 9),
 ('price_analysis', 'L1 प्राइस एनालिसिस', 'L1 price analysis', 'पुराने रिज़ल्ट देखकर सही रेट सुझाव', 'Suggested rate based on past results', 999, 1999, 'प्रति टेंडर', 'per tender', 'stats-chart-outline', true, 10),
 ('expert_call', 'टेंडर एक्सपर्ट से कॉल', 'Call with a tender expert', '30 मिनट कॉल: शर्तें, डॉक्युमेंट, रणनीति', '30-minute call: conditions, documents, strategy', 499, 999, 'प्रति कॉल', 'per call', 'call-outline', false, 11)
on conflict (code) do nothing;

create table if not exists public.service_requests (
  id uuid primary key default gen_random_uuid(),
  service_code text not null references public.services(code),
  business_id uuid not null references public.businesses(id) on delete cascade,
  tender_id uuid references public.tenders(id) on delete set null,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'new' check (status in ('new','contacted','in_progress','done','cancelled')),
  quoted_inr integer,
  assigned_to text,
  customer_note text,
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists service_requests_status on public.service_requests (status, created_at desc);
create unique index if not exists service_requests_open_once
  on public.service_requests (service_code, business_id, coalesce(tender_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status in ('new','contacted','in_progress');
alter table public.service_requests enable row level security;
create policy p_sr_read on public.service_requests for select using (public.can_access_business(business_id) or public.is_admin());
create policy p_sr_insert on public.service_requests for insert
  with check (requested_by = auth.uid() and public.can_access_business(business_id) and status = 'new'
              and quoted_inr is null and admin_note is null and assigned_to is null);
create policy p_sr_admin on public.service_requests for update using (public.is_admin());
create trigger t_sr_upd before update on public.service_requests for each row execute function public.touch_updated_at();

-- Purani Bid Seva requests naye table me
insert into public.service_requests (service_code, business_id, tender_id, requested_by, status, quoted_inr, assigned_to, customer_note, admin_note, created_at)
select 'bid_filing', business_id, tender_id, requested_by,
       case status when 'assigned' then 'contacted' when 'submitted' then 'done' when 'closed' then 'done' else status end,
       fee_inr, assigned_to, customer_note, admin_note, created_at
from public.bid_seva_requests
on conflict do nothing;

-- ---------- 6. Tender par apna note (consultant/MSME) ----------
alter table public.matches add column if not exists note text;
grant update (status, feedback, note) on public.matches to authenticated;

-- ---------- 7. Consultant dashboard ----------
create or replace function public.consultant_overview()
returns table (business_id uuid, name text, city text, whatsapp text, client_alerts boolean, new_today bigint, open_total bigint,
               closing_3d bigint, interested bigint, applied bigint, won bigint, docs_expiring bigint, completeness integer)
language sql stable security definer set search_path = public as $$
  select b.id, b.name, coalesce(b.city, b.district), b.whatsapp, b.client_alerts,
    count(*) filter (where m.created_at > now() - interval '24 hours' and m.status <> 'skipped'),
    count(*) filter (where m.status = 'new' and (t.end_date is null or t.end_date > now())),
    count(*) filter (where m.status in ('new','interested','applied') and t.end_date between now() and now() + interval '3 days'),
    count(*) filter (where m.status = 'interested'),
    count(*) filter (where m.status = 'applied'),
    count(*) filter (where m.status = 'won'),
    (select count(*) from public.business_documents d where d.business_id = b.id and d.valid_till <= current_date + 30),
    public.profile_completeness(b)
  from public.businesses b
  left join public.matches m on m.business_id = b.id and m.verdict in ('eligible','maybe')
  left join public.tenders t on t.id = m.tender_id
  where b.owner_id = auth.uid()
  group by b.id
  order by b.created_at;
$$;
revoke execute on function public.consultant_overview() from public, anon;
grant execute on function public.consultant_overview() to authenticated;

-- Client report link naya banao (purana link band)
create or replace function public.rotate_report_token(p_business uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare tok uuid := gen_random_uuid();
begin
  update public.businesses set report_token = tok where id = p_business and owner_id = auth.uid();
  if not found then raise exception 'NOT_ALLOWED'; end if;
  return tok;
end $$;
revoke execute on function public.rotate_report_token(uuid) from public, anon;
grant execute on function public.rotate_report_token(uuid) to authenticated;

-- ---------- 8. Client ka report page (bina login, sirf token se) ----------
create or replace function public.client_report(p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b public.businesses; pr public.profiles; f jsonb; items jsonb;
begin
  select * into b from public.businesses where report_token = p_token and active;
  if b.id is null then return null; end if;
  select * into pr from public.profiles where id = b.owner_id;
  f := public.features_of(b.owner_id);
  if not coalesce((f->>'active')::boolean, false) then
    return jsonb_build_object('business', b.name, 'firm', coalesce(pr.firm_name, pr.full_name), 'firm_phone', pr.firm_phone, 'active', false, 'items', '[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'title', t.title, 'buyer', coalesce(t.department, t.organisation, t.ministry), 'source', t.source,
      'external_id', t.external_id, 'end_date', t.end_date, 'est_value', t.est_value, 'emd', t.emd,
      'verdict', m.verdict, 'status', m.status, 'link', t.link,
      'score', case when (f->>'score')::boolean then m.score end,
      'reason_hi', m.reason_hi, 'reason_en', m.reason_en,
      'summary_hi', case when (f->>'summary')::boolean then t.summary_hi end,
      'summary_en', case when (f->>'summary')::boolean then t.summary_en end,
      'is_new', m.created_at > now() - interval '24 hours')
    order by m.created_at desc, m.score desc), '[]'::jsonb) into items
  from (select * from public.matches where business_id = b.id and verdict in ('eligible','maybe') and status <> 'skipped'
        order by created_at desc limit 60) m
  join public.tenders t on t.id = m.tender_id
  where t.end_date is null or t.end_date > now();
  return jsonb_build_object('business', b.name, 'city', coalesce(b.city, b.district), 'firm', coalesce(pr.firm_name, pr.full_name),
    'firm_phone', coalesce(pr.firm_phone, pr.phone), 'language', pr.language, 'active', true, 'generated_at', now(), 'items', items);
end $$;
revoke execute on function public.client_report(uuid) from public;
grant execute on function public.client_report(uuid) to anon, authenticated;

-- ---------- 9. Admin: services stats ----------
create or replace function public.admin_service_stats()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.is_admin() then jsonb_build_object(
    'new', (select count(*) from public.service_requests where status = 'new'),
    'open', (select count(*) from public.service_requests where status in ('new','contacted','in_progress')),
    'done_30d', (select count(*) from public.service_requests where status = 'done' and updated_at > now() - interval '30 days'),
    'revenue_30d', (select coalesce(sum(quoted_inr), 0) from public.service_requests where status = 'done' and updated_at > now() - interval '30 days')
  ) end;
$$;

-- ---------- 10. Regional bhasha translations ka cache (sirf server) ----------
create table if not exists public.text_cache (
  key text primary key,
  lang text not null,
  value jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.text_cache enable row level security;

-- ---------- 11. Naye notification types ----------
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('digest','reminder','corrigendum','broadcast','otp','billing','client_report','consultant_digest','doc_expiry','service'));

-- Document renew hua (nayi tareekh) → reminder dobara chalu
create or replace function public.docs_reset_reminder() returns trigger language plpgsql as $$
begin
  if new.valid_till is distinct from old.valid_till then new.reminded_at := null; end if;
  return new;
end $$;
drop trigger if exists t_docs_reset on public.business_documents;
create trigger t_docs_reset before update on public.business_documents for each row execute function public.docs_reset_reminder();

-- ---------- 12. Feed / detail me apna note bhi ----------
create or replace function public._match_json(m public.matches, t public.tenders, f jsonb) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'id', m.id, 'business_id', m.business_id, 'verdict', m.verdict,
    'score', case when (f->>'score')::boolean then m.score else null end,
    'reason_hi', m.reason_hi, 'reason_en', m.reason_en, 'status', m.status, 'feedback', m.feedback, 'note', m.note,
    'created_at', m.created_at,
    'tenders', jsonb_build_object(
      'id', t.id, 'source', t.source, 'external_id', t.external_id, 'title', t.title, 'ministry', t.ministry,
      'department', t.department, 'organisation', t.organisation, 'location', t.location, 'quantity', t.quantity,
      'end_date', t.end_date, 'prev_end_date', t.prev_end_date, 'corrigendum_at', t.corrigendum_at,
      'est_value', t.est_value, 'emd', t.emd, 'turnover_req_lakh', t.turnover_req_lakh,
      'experience_req_years', t.experience_req_years, 'mse_exemption', t.mse_exemption,
      'startup_exemption', t.startup_exemption, 'mse_preference', t.mse_preference, 'link', t.link,
      'summary_hi', case when (f->>'summary')::boolean then t.summary_hi else null end,
      'summary_en', case when (f->>'summary')::boolean then t.summary_en else null end,
      'documents', case when (f->>'summary')::boolean then to_jsonb(t.documents) else null end));
$$;
-- Document vault ki files: private bucket "documents", path = <business_id>/<doc_type>-<time>.<ext>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 5242880, array['application/pdf','image/jpeg','image/png'])
on conflict (id) do nothing;

create policy docs_read on storage.objects for select to authenticated
  using (bucket_id = 'documents' and public.can_access_business(((storage.foldername(name))[1])::uuid));
create policy docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and public.can_access_business(((storage.foldername(name))[1])::uuid));
create policy docs_update on storage.objects for update to authenticated
  using (bucket_id = 'documents' and public.can_access_business(((storage.foldername(name))[1])::uuid));
create policy docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and public.can_access_business(((storage.foldername(name))[1])::uuid));
-- Plans (price GST ke bina). Razorpay plan ID baad me admin panel se daalein.
insert into public.plans (code, tier, name_hi, name_en, price_inr, billing, client_limit, sort, features_hi, features_en) values
('basic_m','basic','बेसिक','Basic',299,'monthly',1,1,
  array['रोज़ मैच किए गए टेंडर (Push + ऐप)','बजट फ़िल्टर','एलिजिबिलिटी चेक','डेडलाइन रिमाइंडर'],
  array['Daily matched tenders (Push + app)','Budget filter','Eligibility check','Deadline reminders']),
('basic_y','basic','बेसिक (सालाना)','Basic (Yearly)',2999,'yearly',1,2,
  array['बेसिक के सारे फ़ीचर','2 महीने मुफ़्त'],
  array['All Basic features','2 months free']),
('pro_m','pro','प्रो','Pro',799,'monthly',1,3,
  array['बेसिक के सारे फ़ीचर','हिंदी समरी','मैच स्कोर','कोरिजेंडम अलर्ट','बिड सेवा में प्राथमिकता'],
  array['Everything in Basic','Hindi summary','Match Score','Corrigendum alerts','Priority Bid Seva']),
('pro_y','pro','प्रो (सालाना)','Pro (Yearly)',7999,'yearly',1,4,
  array['प्रो के सारे फ़ीचर','2 महीने मुफ़्त'],
  array['All Pro features','2 months free']),
('consultant_m','consultant','कंसल्टेंट','Consultant',1999,'monthly',10,5,
  array['10 क्लाइंट तक','हर क्लाइंट के लिए प्रो फ़ीचर','क्लाइंट को ऐप में टेंडर अपडेट भेजें'],
  array['Up to 10 clients','Pro features for every client','Share tender updates with clients in-app']),
('consultant_plus_m','consultant_plus','कंसल्टेंट प्लस','Consultant Plus',3999,'monthly',30,6,
  array['30 क्लाइंट तक','कंसल्टेंट के सारे फ़ीचर'],
  array['Up to 30 clients','All Consultant features'])
on conflict (code) do nothing;


-- =====================================================================
-- 7. has_active_access me 'authenticated' status (1 din grace)
-- =====================================================================
create or replace function public.has_active_access(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.subscriptions s
    where s.profile_id = p
      and (p = auth.uid() or auth.uid() is null or public.is_admin())
      and s.status in ('trialing','active','past_due','cancelled','authenticated')
      and s.current_period_end > now()
  );
$$;

-- =====================================================================
-- 8. Help & Support requests (App → Admin panel /admin/support)
-- =====================================================================
create table if not exists public.support_requests (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete set null,
  subject text not null,
  message text not null,
  status text not null default 'open' check (status in ('open','in_progress','resolved','closed')),
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_requests_status on public.support_requests (status, created_at desc);
create index if not exists support_requests_profile on public.support_requests (profile_id, created_at desc);
alter table public.support_requests enable row level security;
drop policy if exists p_support_read on public.support_requests;
create policy p_support_read on public.support_requests for select
  using (profile_id = auth.uid() or public.is_admin());
drop policy if exists p_support_insert on public.support_requests;
create policy p_support_insert on public.support_requests for insert
  with check (profile_id = auth.uid() and status = 'open' and admin_note is null);
drop policy if exists p_support_admin on public.support_requests;
create policy p_support_admin on public.support_requests for update
  using (public.is_admin());
drop trigger if exists t_support_upd on public.support_requests;
create trigger t_support_upd before update on public.support_requests
  for each row execute function public.touch_updated_at();
grant select, insert, update on public.support_requests to authenticated;

-- =====================================================================
-- 9. Admin Dashboard ke liye Supabase Realtime (WebSocket)
-- =====================================================================
do $$
declare tbl text;
begin
  foreach tbl in array array[
    'profiles',
    'businesses',
    'matches',
    'service_requests',
    'support_requests',
    'payments',
    'run_logs'
  ] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    exception when duplicate_object then
      null;
    end;
  end loop;
end $$;

-- =====================================================================
-- 10. Python Scraper Tracking Tables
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
insert into public.tender_sources (code, name, base_url, enabled, rate_limit_seconds) values
  ('GEM', 'GeM (Government e-Marketplace)', 'https://bidplus.gem.gov.in/all-bids', true, 1.0),
  ('UP', 'Uttar Pradesh e-Tender Portal (NIC GePNIC)', 'https://etender.up.nic.in/nicgep/app', false, 1.5)
on conflict (code) do nothing;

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

drop policy if exists p_tsrc_read on public.tender_sources;
create policy p_tsrc_read on public.tender_sources for select using (auth.role() = 'authenticated');
drop policy if exists p_tdoc_admin on public.tender_documents;
create policy p_tdoc_admin on public.tender_documents for select using (public.is_admin());
drop policy if exists p_tcorr_read on public.tender_corrigenda;
create policy p_tcorr_read on public.tender_corrigenda for select using (auth.role() = 'authenticated');
drop policy if exists p_sjobs_admin on public.scrape_jobs;
create policy p_sjobs_admin on public.scrape_jobs for select using (public.is_admin());
drop policy if exists p_slogs_admin on public.scrape_logs;
create policy p_slogs_admin on public.scrape_logs for select using (public.is_admin());
