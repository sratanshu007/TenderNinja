-- =====================================================================
-- TenderNinja — has_active_access me 'authenticated' status add karo
-- (autopay mandate approved, pehla charge pending: 1 din ki grace)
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
