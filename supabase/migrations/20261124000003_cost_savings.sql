-- Kharcha bachane wale badlaav
-- 1) Dopahar ka digest sirf app push se: alag se yaad rakhna ki push gaya ya nahi
alter table public.matches add column if not exists pushed_at timestamptz;

-- 2) PDF summary OpenAI Batch API se (50% sasta): PDF ka text tab tak yahan rukta hai
alter table public.tenders add column if not exists pdf_text text;
create index if not exists tenders_pending_summary on public.tenders (created_at)
  where pdf_text is not null and summary_hi is null;
