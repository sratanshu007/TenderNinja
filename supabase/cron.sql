-- =====================================================================
-- TenderNinja — Cron jobs (functions deploy hone ke BAAD SQL Editor me chalaayein)
-- Pehle neeche ki 2 lines me apni values daal ke chalaayein:
--   select vault.create_secret('https://<PROJECT_REF>.supabase.co', 'ts_project_url');
--   select vault.create_secret('<CRON_SECRET jo functions secrets me daala>', 'ts_cron_secret');
-- Saare time UTC me hain (IST = UTC + 5:30)
-- =====================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.ts_call(fn text, payload jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'ts_project_url') || '/functions/v1/' || fn,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ts_cron_secret')),
    body := payload,
    timeout_milliseconds := 5000);
end $$;

-- 06:30–07:00 IST, har 5 min: naye tenders laao (har run 25 keywords, cursor se aage badhta hai)
select cron.schedule('ts-fetch',   '0-30/5 1 * * *',   $$ select public.ts_call('fetch-tenders') $$);
-- 06:40–08:25 IST, har 5 min: GeM PDF + AI summary (batch me)
select cron.schedule('ts-enrich',  '10-55/5 1 * * *',  $$ select public.ts_call('enrich-tenders') $$);
select cron.schedule('ts-enrich-b','0-25/5 2 * * *',   $$ select public.ts_call('enrich-tenders') $$);
-- 08:00–08:50 IST, har 5 min: businesses ke liye matching (batch me)
select cron.schedule('ts-match',   '30-59/5 2 * * *',  $$ select public.ts_call('match-tenders') $$);
-- 09:00 IST: WhatsApp + push digest
select cron.schedule('ts-digest',  '30 3 * * *',       $$ select public.ts_call('send-digest') $$);
-- 10:00 IST aur 18:00 IST: deadline reminder + corrigendum alert
select cron.schedule('ts-alerts-am', '30 4 * * *',     $$ select public.ts_call('alerts') $$);
select cron.schedule('ts-alerts-pm', '30 12 * * *',    $$ select public.ts_call('alerts') $$);
-- Dopahar 13:30 IST: ek aur fetch (dopahar ke naye tender) + enrich + match
select cron.schedule('ts-fetch-2', '0-20/5 8 * * *',   $$ select public.ts_call('fetch-tenders') $$);
select cron.schedule('ts-enrich-2','5-25/5 8 * * *',   $$ select public.ts_call('enrich-tenders') $$);
select cron.schedule('ts-match-2', '30-59/5 8 * * *',  $$ select public.ts_call('match-tenders') $$);
-- 15:30 IST: dopahar ke naye matches sirf app push se (WhatsApp din me ek hi baar, subah)
select cron.schedule('ts-digest-2','0 10 * * *',       $$ select public.ts_call('send-digest', '{"push_only": true}'::jsonb) $$);
-- 11:00 IST: trial/plan khatam hone se pehle WhatsApp pe autopay link
select cron.schedule('ts-billing',  '30 5 * * *',       $$ select public.ts_call('billing-reminders') $$);
-- Har 20 min: PDF summaries OpenAI Batch API se (AI_SUMMARY_MODE=batch)
select cron.schedule('ts-ai-batch','*/20 * * * *',     $$ select public.ts_call('ai-batch') $$);
