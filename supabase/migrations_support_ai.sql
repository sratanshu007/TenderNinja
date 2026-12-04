-- Safe additive SQL for TenderNinja AI Support Assistant
-- Run in Supabase Cloud Dashboard -> SQL Editor (preserves all existing data)

alter table public.support_requests add column if not exists ticket_number text unique;
alter table public.support_requests add column if not exists conversation_id uuid;
alter table public.support_requests add column if not exists category text not null default 'Other';
alter table public.support_requests add column if not exists priority text not null default 'Normal';
alter table public.support_requests add column if not exists assigned_admin_id uuid references public.profiles(id) on delete set null;
alter table public.support_requests add column if not exists resolution text;
alter table public.support_requests add column if not exists resolved_at timestamptz;
alter table public.support_requests add column if not exists updated_at timestamptz not null default now();

create table if not exists public.support_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete set null,
  subject text not null default 'TenderNinja Support',
  status text not null default 'open' check (status in ('open', 'escalated', 'resolved', 'closed')),
  language text not null default 'hinglish',
  assigned_admin_id uuid references public.profiles(id) on delete set null,
  escalated_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_support_conversations_user on public.support_conversations (user_id, updated_at desc);

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.support_conversations(id) on delete cascade,
  sender_type text not null check (sender_type in ('user', 'ai', 'admin', 'system')),
  sender_id uuid,
  message text not null,
  message_type text not null default 'text',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_support_messages_conv on public.support_messages (conversation_id, created_at asc);

create table if not exists public.support_knowledge_articles (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  title_hi text not null,
  title_en text not null,
  content_hi text not null,
  content_en text not null,
  keywords text[] not null default '{}',
  source_ref text not null default 'TenderNinja Docs',
  status text not null default 'published' check (status in ('draft', 'published', 'archived')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.support_ticket_events (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_requests(id) on delete cascade,
  actor_id uuid,
  actor_role text not null default 'system',
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_support_ticket_events_ticket on public.support_ticket_events (ticket_id, created_at asc);

create table if not exists public.support_feedback (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references public.support_messages(id) on delete cascade,
  conversation_id uuid references public.support_conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  rating integer not null check (rating in (-1, 1)),
  comment text,
  created_at timestamptz not null default now()
);
