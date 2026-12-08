-- Free-trial rule: each keyword slot can be replaced only once.
-- Stores which slots were already replaced, e.g. {"0":1,"2":1}
alter table public.businesses
  add column if not exists keyword_swaps jsonb not null default '{}'::jsonb;

-- OPTIONAL one-time clean-up after the keyword-relevance fix (old rows were tagged with ALL keywords).
-- Run only if you want old unrelated matches to disappear; users get fresh matches on the next "Find tenders".
-- update public.tenders set keywords_hit = '{}';
-- delete from public.matches where status = 'new';
