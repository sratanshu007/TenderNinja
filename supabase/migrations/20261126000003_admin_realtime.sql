-- =====================================================================
-- TenderNinja — Admin Dashboard ke liye Supabase Realtime (WebSocket)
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
