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
  ('support_whatsapp', '"919250119045"', true),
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

-- ---------- 8. Pay links (WhatsApp se jaane wale, bina login ke payment) ----------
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
