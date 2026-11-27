-- =====================================================================
-- TenderNinja — Help & Support requests (App → Admin panel)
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

create policy p_support_read on public.support_requests for select
  using (profile_id = auth.uid() or public.is_admin());

create policy p_support_insert on public.support_requests for insert
  with check (profile_id = auth.uid() and status = 'open' and admin_note is null);

create policy p_support_admin on public.support_requests for update
  using (public.is_admin());

create trigger t_support_upd before update on public.support_requests
  for each row execute function public.touch_updated_at();

grant select, insert, update on public.support_requests to authenticated;
