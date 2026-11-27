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
