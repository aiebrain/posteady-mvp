-- Phase 2: materials, idea feeds, brand rules, threads, queues, recurring,
-- card news, video, notifications. RLS follows the Phase 1 workspace membership helpers.

alter table personas add column if not exists learned_edits jsonb not null default '[]'::jsonb;
alter table personas add column if not exists learned_likes jsonb not null default '[]'::jsonb;
alter table personas add column if not exists wording_suggestions jsonb not null default '[]'::jsonb;
alter table personas add column if not exists affiliate_mode text not null default 'standard'
  check (affiliate_mode in ('standard', 'ad', 'tag'));

alter table drafts add column if not exists idea_id uuid;
alter table drafts add column if not exists length_mode text check (length_mode in ('short', 'persona', 'full'));
alter table drafts add column if not exists required_phrases jsonb not null default '[]'::jsonb;
alter table drafts add column if not exists product_ids uuid[] not null default '{}';
alter table drafts add column if not exists claim_check jsonb;

alter table posts add column if not exists recurring_series_id uuid;
alter table posts add column if not exists occurrence_index int;
alter table posts add column if not exists first_comment_status text
  check (first_comment_status in ('planned', 'posted', 'failed', 'skipped'));

create table idea_sources (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  source_type text not null check (source_type in ('rss', 'atom', 'youtube', 'instagram', 'x', 'threads', 'tiktok', 'facebook_page', 'linkedin_company', 'reddit', 'telegram', 'github', 'google_keyword')),
  url text not null,
  title text,
  is_competitor boolean not null default false,
  last_fetched_at timestamptz,
  fetch_status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idea_sources_ws_idx on idea_sources (workspace_id);

create table idea_items (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references idea_sources(id) on delete cascade,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  external_id text not null,
  title text,
  body text,
  url text,
  media jsonb not null default '[]'::jsonb,
  published_at timestamptz,
  metrics jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (source_id, external_id)
);

create table ideas (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  origin text not null check (origin in ('auto_search', 'manual_search', 'ai_create', 'file', 'share', 'idea_feed', 'pipeline', 'remake_suggestion')),
  input_type text check (input_type in ('link', 'text', 'prompt', 'search', 'file')),
  input_ref jsonb not null default '{}'::jsonb,
  title text,
  summary text,
  angle text,
  status text not null default 'new' check (status in ('new', 'used', 'discarded')),
  draft_id uuid,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table brand_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  account_group_id uuid references account_groups(id) on delete cascade,
  proper_nouns jsonb not null default '[]'::jsonb,
  forbidden_words jsonb not null default '[]'::jsonb,
  required_phrases jsonb not null default '[]'::jsonb,
  claim_patterns jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index brand_rules_scope_idx on brand_rules (workspace_id, coalesce(account_group_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table products (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  price text,
  purchase_url text,
  ingredients text,
  allowed_claims text[] not null default '{}',
  purchase_link_position text not null default 'body' check (purchase_link_position in ('first_comment', 'body')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.enforce_product_limit() returns trigger
language plpgsql as $$
begin
  if (select count(*) from products where workspace_id = new.workspace_id) >= 100 then
    raise exception '제품은 워크스페이스당 100개까지입니다';
  end if;
  return new;
end;
$$;

create trigger products_limit before insert on products
  for each row execute function public.enforce_product_limit();

create table localization_settings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  account_group_id uuid references account_groups(id) on delete cascade,
  language text not null,
  country text,
  tone_guideline text,
  closing_cta text,
  required_phrases jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table post_segments (
  post_id uuid not null references posts(id) on delete cascade,
  position smallint not null check (position between 1 and 25),
  body text not null,
  media_ids uuid[] not null default '{}',
  platform_post_id text,
  status text not null default 'queued',
  primary key (post_id, position)
);

create table recurring_series (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  kind text not null check (kind in ('recurring', 'event_reminder')),
  social_account_id uuid not null references social_accounts(id) on delete cascade,
  body text not null,
  interval_unit text check (interval_unit in ('day', 'week', 'month')),
  interval_n smallint check (interval_n between 1 and 12),
  weekdays smallint[] not null default '{}',
  event_at timestamptz,
  reminder_offsets text[] not null default '{}',
  end_mode text check (end_mode in ('count', 'date')),
  end_count smallint check (end_count is null or end_count <= 60),
  end_date date,
  status text not null default 'active' check (status in ('active', 'canceled')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table posts drop constraint if exists posts_recurring_series_fk;
alter table posts
  add constraint posts_recurring_series_fk
  foreign key (recurring_series_id) references recurring_series(id) on delete set null;

create table auto_reposts (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts(id) on delete cascade,
  delay_minutes int not null check (delay_minutes >= 0 and delay_minutes <= 43200),
  run_at timestamptz not null,
  status text not null default 'planned' check (status in ('planned', 'reposted', 'skipped', 'failed', 'canceled')),
  platform_repost_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table bulk_imports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  uploaded_by uuid references auth.users(id),
  total_rows int not null check (total_rows <= 200),
  valid_rows int not null default 0,
  failed_rows int not null default 0,
  row_errors jsonb not null default '[]'::jsonb,
  status text not null default 'validating',
  created_at timestamptz not null default now()
);

create table carousels (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  source jsonb not null,
  design_mode text not null check (design_mode in ('ai', 'template', 'free', 'blank')),
  template_id text,
  ratio text not null check (ratio in ('1:1', '3:4', '4:5', '9:16', '16:9')),
  structure text,
  language text not null default 'ko',
  status text not null default 'generating',
  credits_charged int not null default 0,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table carousel_slides (
  id uuid primary key default gen_random_uuid(),
  carousel_id uuid not null references carousels(id) on delete cascade,
  position smallint not null,
  canvas jsonb not null,
  unique (carousel_id, position)
);

create table videos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  kind text not null check (kind in ('reels', 'clip', 'ai_video', 'stitch', 'external')),
  source jsonb not null default '{}'::jsonb,
  reel_type text,
  language text not null default 'ko',
  script text,
  scenes jsonb not null default '[]'::jsonb,
  timeline jsonb not null default '{}'::jsonb,
  caption_style jsonb not null default '{}'::jsonb,
  output_ratio text not null default '9:16',
  duration_sec numeric check (duration_sec is null or duration_sec <= 180),
  status text not null default 'draft',
  parent_video_id uuid references videos(id) on delete set null,
  content_hash text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table video_renders (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references videos(id) on delete cascade,
  variant text not null,
  content_hash text not null,
  storage_key text,
  bytes int,
  width int,
  height int,
  status text not null default 'queued',
  credits_charged int not null default 0,
  created_at timestamptz not null default now(),
  unique (video_id, variant, content_hash)
);

create table long_videos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  source_url text,
  file_name text,
  duration_sec numeric not null check (duration_sec > 0 and duration_sec <= 10800),
  bytes bigint not null check (bytes >= 0 and bytes <= 10737418240),
  analysis_status text not null,
  credits_charged int not null default 0,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table video_clips (
  id uuid primary key default gen_random_uuid(),
  long_video_id uuid not null references long_videos(id) on delete cascade,
  start_sec numeric not null,
  end_sec numeric not null,
  score numeric,
  reason text,
  layout text,
  purpose text,
  video_id uuid references videos(id) on delete set null
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  workspace_id uuid references workspaces(id) on delete cascade,
  user_id uuid references auth.users(id),
  kind text not null check (kind in ('publish_failed', 'publish_unknown')),
  channel text not null check (channel in ('log', 'smtp')),
  recipients text[] not null default '{}',
  subject text not null,
  body text not null,
  created_at timestamptz not null default now()
);

grant select, insert, update, delete on
  idea_sources, idea_items, ideas, brand_rules, products, localization_settings,
  post_segments, recurring_series, auto_reposts, bulk_imports, carousels, carousel_slides,
  videos, video_renders, long_videos, video_clips, notifications
to authenticated;

alter table idea_sources enable row level security;
alter table idea_items enable row level security;
alter table ideas enable row level security;
alter table brand_rules enable row level security;
alter table products enable row level security;
alter table localization_settings enable row level security;
alter table post_segments enable row level security;
alter table recurring_series enable row level security;
alter table auto_reposts enable row level security;
alter table bulk_imports enable row level security;
alter table carousels enable row level security;
alter table carousel_slides enable row level security;
alter table videos enable row level security;
alter table video_renders enable row level security;
alter table long_videos enable row level security;
alter table video_clips enable row level security;
alter table notifications enable row level security;

alter table idea_sources force row level security;
alter table idea_items force row level security;
alter table ideas force row level security;
alter table brand_rules force row level security;
alter table products force row level security;
alter table localization_settings force row level security;
alter table post_segments force row level security;
alter table recurring_series force row level security;
alter table auto_reposts force row level security;
alter table bulk_imports force row level security;
alter table carousels force row level security;
alter table carousel_slides force row level security;
alter table videos force row level security;
alter table video_renders force row level security;
alter table long_videos force row level security;
alter table video_clips force row level security;
alter table notifications force row level security;

create policy idea_sources_all on idea_sources for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));
create policy idea_items_all on idea_items for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));
create policy ideas_all on ideas for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));
create policy brand_rules_all on brand_rules for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));
create policy products_all on products for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));
create policy localization_all on localization_settings for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));
create policy recurring_all on recurring_series for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));
create policy bulk_all on bulk_imports for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));
create policy carousels_all on carousels for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));
create policy videos_all on videos for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));
create policy long_videos_all on long_videos for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));
create policy notifications_select on notifications for select to authenticated
  using (public.is_org_member(organization_id));

create policy post_segments_all on post_segments for all to authenticated
  using (exists (select 1 from posts p where p.id = post_segments.post_id and public.is_workspace_member(p.workspace_id)))
  with check (exists (select 1 from posts p where p.id = post_segments.post_id and public.can_write_workspace(p.workspace_id)));
create policy auto_reposts_all on auto_reposts for all to authenticated
  using (exists (select 1 from posts p where p.id = auto_reposts.post_id and public.is_workspace_member(p.workspace_id)))
  with check (exists (select 1 from posts p where p.id = auto_reposts.post_id and public.can_write_workspace(p.workspace_id)));
create policy carousel_slides_all on carousel_slides for all to authenticated
  using (exists (select 1 from carousels c where c.id = carousel_slides.carousel_id and public.is_workspace_member(c.workspace_id)))
  with check (exists (select 1 from carousels c where c.id = carousel_slides.carousel_id and public.can_write_workspace(c.workspace_id)));
create policy video_renders_select on video_renders for select to authenticated
  using (exists (select 1 from videos v where v.id = video_renders.video_id and public.is_workspace_member(v.workspace_id)));
create policy video_clips_all on video_clips for all to authenticated
  using (exists (select 1 from long_videos v where v.id = video_clips.long_video_id and public.is_workspace_member(v.workspace_id)))
  with check (exists (select 1 from long_videos v where v.id = video_clips.long_video_id and public.can_write_workspace(v.workspace_id)));

create policy posting_slots_write on posting_slots for all to authenticated
  using (exists (select 1 from social_accounts a where a.id = posting_slots.social_account_id and public.can_write_workspace(a.workspace_id)))
  with check (exists (select 1 from social_accounts a where a.id = posting_slots.social_account_id and public.can_write_workspace(a.workspace_id)));
