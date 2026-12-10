-- Free trial: 3 keywords, and ONE keyword may be swapped ONE time (enforced by the backend).
-- Safe to run more than once.
alter table public.profiles
  add column if not exists trial_keyword_changes_used integer not null default 0;
