-- Phase 1 schema: tenancy, social accounts, personas, posts, media, credits.
-- Matches the Posteady PRD section 3 design for MVP tables.
-- Safe to run on Supabase or a local Postgres 16 (including PGlite tests).

create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  created_at timestamptz not null default now()
);

create or replace function auth.uid() returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

create or replace function public.touch_updated_at() returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_user_id uuid not null references auth.users(id),
  purpose text check (purpose in ('create_and_publish', 'schedule_only', 'create_only')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table organization_members (
  organization_id uuid not null references organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  org_role text not null check (org_role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id),
  unique (user_id)
);

create table workspaces (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  kind text check (kind in ('client', 'brand', 'project')),
  language text not null default 'ko',
  timezone text not null default 'Asia/Seoul',
  default_account_id uuid,
  default_analytics_period text default '30d',
  default_page text,
  dm_view_enabled boolean not null default true,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index workspaces_org_idx on workspaces (organization_id) where deleted_at is null;

create type ws_role as enum ('owner', 'admin', 'member', 'client');

create table workspace_members (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role ws_role not null default 'member',
  permissions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table account_groups (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, name)
);

create type sns_platform as enum ('threads', 'x', 'linkedin', 'instagram', 'tiktok', 'youtube', 'facebook');

create table social_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  account_group_id uuid references account_groups(id) on delete set null,
  platform sns_platform not null,
  platform_account_id text not null,
  account_type text,
  username text,
  display_name text,
  avatar_url text,
  country text,
  status text not null default 'connected' check (status in ('connected', 'reconnect_required', 'disconnected')),
  connected_by uuid references auth.users(id),
  connected_via text check (connected_via in ('app', 'client_link', 'ai_link')),
  dm_visibility text not null default 'workspace' check (dm_visibility in ('workspace', 'connector_only', 'hidden')),
  ig_story_crosspost_default boolean default false,
  sample_post_count int not null default 0 check (sample_post_count >= 0),
  scopes text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index social_accounts_global_unique on social_accounts (platform, platform_account_id);

alter table workspaces
  add constraint workspaces_default_account_fk
  foreign key (default_account_id) references social_accounts(id) on delete set null;

create table social_tokens (
  social_account_id uuid primary key references social_accounts(id) on delete cascade,
  access_token_enc bytea not null,
  refresh_token_enc bytea,
  key_version smallint not null default 1,
  expires_at timestamptz,
  refresh_expires_at timestamptz,
  last_refreshed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table personas (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  social_account_id uuid references social_accounts(id) on delete cascade,
  slot char(1) not null check (slot in ('A', 'B')),
  name text not null,
  source_method text check (source_method in ('own', 'brand_description', 'other_account', 'post_links', 'copy')),
  concept text,
  target_audience text,
  hook_style text,
  sentence_style text,
  cta_pattern text,
  core_topics text[],
  extra_instructions text,
  sample_count int,
  status text not null default 'ready' check (status in ('analyzing', 'ready', 'failed', 'insufficient_sample')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index personas_slot_unique on personas (
  workspace_id,
  coalesce(social_account_id, '00000000-0000-0000-0000-000000000000'::uuid),
  slot
);

create type post_status as enum (
  'draft', 'pending_approval', 'scheduled', 'queued', 'processing',
  'published', 'sent_to_inbox', 'failed', 'needs_check', 'canceled', 'unknown'
);

create table post_groups (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  author_id uuid references auth.users(id),
  common_content jsonb not null,
  created_from text check (created_from in ('composer', 'draft', 'carousel', 'video', 'bulk', 'pipeline', 'recurring', 'api', 'mcp')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table posts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  post_group_id uuid references post_groups(id) on delete set null,
  social_account_id uuid not null references social_accounts(id) on delete cascade,
  author_id uuid references auth.users(id),
  body text,
  media_ids uuid[] default '{}',
  post_type text default 'feed' check (post_type in ('feed', 'reel', 'story', 'short', 'video', 'document', 'carousel', 'quote')),
  platform_options jsonb not null default '{}'::jsonb,
  title text,
  first_comment text,
  status post_status not null default 'draft',
  scheduled_at timestamptz,
  schedule_timezone text,
  published_at timestamptz,
  platform_post_id text,
  platform_post_url text,
  failure_code text,
  failure_message text,
  is_template boolean not null default false,
  attempt smallint not null default 1,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index posts_due_idx on posts (scheduled_at) where status = 'scheduled';
create index posts_ws_status_idx on posts (workspace_id, status, scheduled_at desc);

create table publish_jobs (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts(id) on delete cascade,
  attempt smallint not null default 1,
  status text not null check (status in ('queued', 'scheduled', 'processing', 'published', 'sent_to_inbox', 'failed', 'canceled', 'unknown')),
  run_after timestamptz not null,
  locked_at timestamptz,
  locked_by text,
  platform_container_id text,
  last_error jsonb,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (post_id, attempt)
);

create table posting_slots (
  id uuid primary key default gen_random_uuid(),
  social_account_id uuid not null references social_accounts(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  local_time time not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (social_account_id, weekday, local_time)
);

create table media_folders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, name)
);

create table media_assets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  folder_id uuid references media_folders(id) on delete set null,
  storage_key text not null,
  file_name text,
  mime_type text not null,
  bytes bigint not null check (bytes > 0 and bytes <= 4294967296),
  width int,
  height int,
  duration_sec numeric,
  origin text check (origin in ('upload', 'drive', 'canva', 'figma', 'stock', 'web', 'ai_image', 'ai_video', 'generated', 'share', 'background_removed')),
  upload_status text not null default 'pending' check (upload_status in ('pending', 'uploaded', 'confirmed', 'expired')),
  tags text[] not null default '{}',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table drafts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  persona_id uuid references personas(id) on delete set null,
  board_stage text not null default 'draft' check (board_stage in ('idea', 'draft', 'scheduled', 'published')),
  source_type text check (source_type in ('link', 'text', 'file')),
  source_label text,
  instructions text,
  version int not null default 1,
  credits_charged int not null default 0,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table draft_variants (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references drafts(id) on delete cascade,
  platform sns_platform,
  language text not null default 'ko',
  body text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (draft_id, platform, language)
);

create table plans (
  code text primary key,
  monthly_price_krw int,
  monthly_credits int,
  features jsonb not null default '{}'::jsonb
);

insert into plans (code, monthly_price_krw, monthly_credits, features) values
  ('scheduler', 19000, 100, '{"trial": false}'::jsonb),
  ('creator', 39000, 1500, '{"trial": true}'::jsonb),
  ('pro', 99000, 5000, '{"team": true}'::jsonb),
  ('factory', 199000, 10000, '{"team": true}'::jsonb);

create table subscriptions (
  organization_id uuid primary key references organizations(id) on delete cascade,
  plan_code text not null references plans(code),
  status text not null check (status in ('trialing', 'active', 'past_due', 'canceled', 'expired')),
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table credit_grants (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  kind text not null check (kind in ('monthly', 'purchased', 'trial', 'refund')),
  amount int not null check (amount >= 0),
  remaining int not null check (remaining >= 0 and remaining <= amount),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table credit_ledger (
  id bigserial primary key,
  organization_id uuid not null references organizations(id) on delete cascade,
  workspace_id uuid references workspaces(id) on delete set null,
  user_id uuid references auth.users(id),
  action text not null,
  delta int not null,
  grant_id uuid references credit_grants(id),
  ref_type text,
  ref_id uuid,
  status text not null default 'charged' check (status in ('charged', 'refunded')),
  created_at timestamptz not null default now()
);
create index credit_ledger_org_idx on credit_ledger (organization_id, created_at desc);

create trigger organizations_touch before update on organizations
  for each row execute function public.touch_updated_at();
create trigger workspaces_touch before update on workspaces
  for each row execute function public.touch_updated_at();
create trigger social_accounts_touch before update on social_accounts
  for each row execute function public.touch_updated_at();
create trigger personas_touch before update on personas
  for each row execute function public.touch_updated_at();
create trigger posts_touch before update on posts
  for each row execute function public.touch_updated_at();
create trigger media_assets_touch before update on media_assets
  for each row execute function public.touch_updated_at();
create trigger drafts_touch before update on drafts
  for each row execute function public.touch_updated_at();
create trigger credit_grants_touch before update on credit_grants
  for each row execute function public.touch_updated_at();
