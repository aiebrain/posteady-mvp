-- Phase 3: billing, team, approvals, pipelines, inbox, analytics,
-- competitor spy, Naver rank, link-in-bio, API keys, notifications, ops.

alter table plans add column if not exists included_accounts int;
alter table plans add column if not exists included_users int;
alter table plans add column if not exists included_workspaces int;
alter table plans add column if not exists extra_credit_price_krw numeric;

update plans set
  included_accounts = 1,
  included_users = 1,
  included_workspaces = 1,
  extra_credit_price_krw = 75,
  features = '{"schedule":true,"api":true,"ai_content":true}'::jsonb
where code = 'scheduler';

update plans set
  included_accounts = 3,
  included_users = 1,
  included_workspaces = null,
  extra_credit_price_krw = 60,
  features = '{"schedule":true,"analytics":true,"inbox":true,"comment_automation":true,"idea_search":true,"ai_content":true,"competitor_spy":true,"link_pixels":true,"api":true,"pipelines":true,"naver_rank":true}'::jsonb
where code = 'creator';

update plans set
  included_accounts = 30,
  included_users = 5,
  included_workspaces = 5,
  extra_credit_price_krw = 45,
  features = '{"schedule":true,"analytics":true,"inbox":true,"x_dm":true,"comment_automation":true,"email_resource":true,"idea_search":true,"ai_content":true,"roles":true,"approvals":true,"client_links":true,"client_reports":true,"competitor_spy":true,"sponsored_posts":true,"kakao":true,"link_pixels":true,"api":true,"pipelines":true,"naver_rank":true}'::jsonb
where code = 'pro';

update plans set
  included_accounts = null,
  included_users = null,
  included_workspaces = null,
  extra_credit_price_krw = 30,
  features = '{"schedule":true,"analytics":true,"inbox":true,"x_dm":true,"comment_automation":true,"email_resource":true,"idea_search":true,"ai_content":true,"roles":true,"approvals":true,"client_links":true,"client_reports":true,"competitor_spy":true,"sponsored_posts":true,"kakao":true,"link_pixels":true,"api":true,"pipelines":true,"naver_rank":true}'::jsonb
where code = 'factory';

insert into plans (code, monthly_price_krw, monthly_credits, included_accounts, included_users, included_workspaces, features)
values ('naver_rank', 10000, 0, 0, 1, 1, '{"api":true,"naver_rank":true}'::jsonb)
on conflict (code) do nothing;

alter table subscriptions add column if not exists billing_cycle text check (billing_cycle in ('monthly', 'annual'));
alter table subscriptions add column if not exists account_quantity int not null default 1;
alter table subscriptions add column if not exists credit_quantity int;
alter table subscriptions add column if not exists addons jsonb not null default '{}'::jsonb;
alter table subscriptions add column if not exists pending_downgrade jsonb;
alter table subscriptions add column if not exists payment_provider text;
alter table subscriptions add column if not exists provider_subscription_id text;
alter table subscriptions add column if not exists canceled_at timestamptz;

create table billing_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references organizations(id) on delete cascade,
  provider text not null,
  event_id text not null,
  event_type text not null,
  payload_hash text not null,
  status text not null check (status in ('processed', 'ignored')),
  created_at timestamptz not null default now(),
  unique (provider, event_id)
);

create table workspace_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  email text not null,
  role text not null check (role in ('owner', 'admin', 'member', 'client')),
  permissions jsonb not null default '{}'::jsonb,
  email_language text not null default 'ko',
  token_hash text not null unique,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table connect_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  kind text not null check (kind in ('client', 'ai')),
  platforms text[] not null default '{}',
  dm_visibility text not null default 'workspace' check (dm_visibility in ('workspace', 'connector_only', 'hidden')),
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table approval_policies (
  workspace_id uuid primary key references workspaces(id) on delete cascade,
  flow text not null default 'off' check (flow in ('off', 'approve_only', 'review_then_approve')),
  reviewers uuid[] not null default '{}',
  approvers uuid[] not null default '{}',
  targets text[] not null default '{post,carousel,video}'
);

create table approval_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  target_type text not null check (target_type in ('post', 'carousel', 'video', 'pipeline_stage')),
  target_id uuid not null,
  language text,
  state text not null check (state in ('pending_review', 'pending_approval', 'approved', 'changes_requested', 'on_hold', 'expired')),
  submitted_version int not null,
  content_hash text not null,
  due_at timestamptz,
  requested_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table approval_decisions (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references approval_requests(id) on delete cascade,
  actor_id uuid references auth.users(id),
  via_client_link boolean not null default false,
  decision text not null check (decision in ('review_done', 'approve', 'hold', 'request_changes')),
  reason text,
  snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table client_review_links (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references approval_requests(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table pipelines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  social_account_id uuid references social_accounts(id) on delete cascade,
  name text not null,
  collect_mode text not null default 'auto' check (collect_mode in ('auto', 'approval', 'paused')),
  select_mode text not null default 'approval' check (select_mode in ('auto', 'approval', 'paused')),
  produce_mode text not null default 'approval' check (produce_mode in ('auto', 'approval', 'paused')),
  schedule_mode text not null default 'approval' check (schedule_mode in ('auto', 'approval', 'paused')),
  evaluate_mode text not null default 'auto' check (evaluate_mode in ('auto', 'approval', 'paused')),
  output_format text check (output_format in ('post', 'carousel', 'reels')),
  selection_criteria text,
  collect_interval_hours int not null,
  weekly_draft_cap int not null default 5,
  is_paused boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table pipeline_runs (
  id uuid primary key default gen_random_uuid(),
  pipeline_id uuid not null references pipelines(id) on delete cascade,
  stage text not null check (stage in ('collect', 'select', 'produce', 'schedule', 'evaluate')),
  state text not null check (state in ('running', 'waiting_approval', 'done', 'rejected', 'failed', 'paused')),
  payload jsonb not null default '{}'::jsonb,
  score numeric,
  started_at timestamptz,
  finished_at timestamptz
);

create table comments (
  id uuid primary key default gen_random_uuid(),
  social_account_id uuid not null references social_accounts(id) on delete cascade,
  post_platform_id text,
  platform_comment_id text not null,
  kind text not null default 'comment' check (kind in ('comment', 'mention')),
  author_handle text,
  text text,
  posted_at timestamptz,
  is_replied boolean not null default false,
  is_resolved boolean not null default false,
  is_hidden boolean not null default false,
  parent_comment_id uuid references comments(id),
  unique (social_account_id, platform_comment_id)
);

create table conversations (
  id uuid primary key default gen_random_uuid(),
  social_account_id uuid not null references social_accounts(id) on delete cascade,
  platform_thread_id text not null,
  participant_handle text,
  last_inbound_at timestamptz,
  is_completed boolean not null default false,
  unique (social_account_id, platform_thread_id)
);

create table messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  platform_message_id text not null,
  direction text not null check (direction in ('inbound', 'outbound')),
  text text,
  sent_at timestamptz,
  unique (conversation_id, platform_message_id)
);

create table saved_replies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  title text,
  body text not null,
  created_at timestamptz not null default now()
);

create table comment_automations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  social_account_id uuid not null references social_accounts(id) on delete cascade,
  trigger_type text not null check (trigger_type in ('comment', 'dm')),
  keyword_mode text not null check (keyword_mode in ('any', 'keywords')),
  keywords text[] not null default '{}',
  actions jsonb not null default '[]'::jsonb,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table automation_runs (
  id uuid primary key default gen_random_uuid(),
  automation_id uuid not null references comment_automations(id) on delete cascade,
  trigger_platform_id text not null,
  state text not null,
  result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (automation_id, trigger_platform_id)
);

create table ugc_items (
  id uuid primary key default gen_random_uuid(),
  social_account_id uuid not null references social_accounts(id) on delete cascade,
  platform_post_id text not null,
  permission_state text not null default 'not_requested',
  evidence jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (social_account_id, platform_post_id)
);

create table leads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  automation_id uuid references comment_automations(id) on delete set null,
  email text not null,
  source_id text not null,
  created_at timestamptz not null default now()
);

create table inbox_refreshes (
  social_account_id uuid primary key references social_accounts(id) on delete cascade,
  refreshed_at timestamptz not null
);

create table analytics_daily (
  social_account_id uuid not null references social_accounts(id) on delete cascade,
  day date not null,
  followers int,
  followers_gained int,
  impressions bigint,
  reach bigint,
  engagements bigint,
  primary key (social_account_id, day)
);

create table post_metrics (
  post_id uuid not null,
  social_account_id uuid not null references social_accounts(id) on delete cascade,
  captured_at timestamptz not null,
  views bigint,
  likes int,
  comments int,
  reposts int,
  quotes int,
  shares int,
  saves int,
  watch_time_sec bigint,
  avg_retention numeric,
  primary key (social_account_id, post_id, captured_at)
);

create table client_reports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  period_start date,
  period_end date,
  logo_text text,
  ai_summary text,
  pdf_base64 text,
  share_token_hash text unique,
  schedule text,
  created_at timestamptz not null default now()
);

create table competitors (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  platform text not null check (platform in ('threads', 'instagram', 'tiktok')),
  handle text not null,
  profile jsonb not null default '{}'::jsonb,
  tags text[] not null default '{}',
  last_refreshed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, platform, handle)
);

create table competitor_posts (
  id uuid primary key default gen_random_uuid(),
  competitor_id uuid not null references competitors(id) on delete cascade,
  platform_post_id text not null,
  text text,
  metrics jsonb not null default '{}'::jsonb,
  is_sponsored boolean not null default false,
  posted_at timestamptz,
  unique (competitor_id, platform_post_id)
);

create table rank_targets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  keyword text not null,
  target_url text not null,
  channel text not null check (channel in ('blog', 'cafe', 'clip', 'kin', 'place', 'shopping')),
  check_hour_kst smallint not null check (check_hour_kst in (3, 8, 12, 16, 20)),
  created_at timestamptz not null default now()
);

create table rank_records (
  target_id uuid not null references rank_targets(id) on delete cascade,
  checked_at timestamptz not null,
  rank int,
  ad_rank int,
  on_first_page boolean,
  capture_key text,
  primary key (target_id, checked_at)
);

create table link_pages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9._-]{3,30}$'),
  title text,
  design jsonb not null default '{}'::jsonb,
  pixels jsonb not null default '{}'::jsonb,
  password_hash text,
  hide_badge boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table link_blocks (
  id uuid primary key default gen_random_uuid(),
  link_page_id uuid not null references link_pages(id) on delete cascade,
  block_type text not null,
  position int not null,
  content jsonb not null default '{}'::jsonb
);

create table link_events (
  id bigserial primary key,
  link_page_id uuid not null references link_pages(id) on delete cascade,
  block_id uuid references link_blocks(id) on delete set null,
  event_type text not null check (event_type in ('view', 'click', 'contact', 'inquiry')),
  referrer_host text,
  visitor_hash text,
  occurred_at timestamptz not null default now()
);

create table api_keys (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  owner_user_id uuid not null references auth.users(id),
  name text,
  prefix text not null,
  key_hash text not null unique,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table api_usage_monthly (
  organization_id uuid not null references organizations(id) on delete cascade,
  month date not null,
  calls int not null default 0,
  primary key (organization_id, month)
);

create table api_idempotency_keys (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  request_id text not null,
  payload_hash text not null,
  response jsonb not null,
  created_at timestamptz not null default now(),
  unique (workspace_id, request_id)
);

create table oauth_access_tokens (
  id uuid primary key default gen_random_uuid(),
  api_key_id uuid not null references api_keys(id) on delete cascade,
  token_hash text not null unique,
  scope text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table sns_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  created_at timestamptz not null default now(),
  unique (provider, event_id)
);

create table notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email boolean not null default true,
  web_push boolean not null default false,
  kakao boolean not null default false
);

create table ops_events (
  id uuid primary key default gen_random_uuid(),
  level text not null,
  kind text not null,
  message text not null,
  trace_id text not null,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- RLS. Clients cannot list members or billing. Secret hashes are not readable.

create or replace function public.is_workspace_client(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target and m.user_id = auth.uid() and m.role = 'client'
  );
$$;

create or replace function public.can_view_billing(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_org_owner(target)
    or exists (
      select 1
      from public.workspace_members m
      join public.workspaces w on w.id = m.workspace_id
      where w.organization_id = target
        and m.user_id = auth.uid()
        and m.role in ('owner', 'admin', 'member')
    );
$$;

grant execute on function public.is_workspace_client(uuid) to authenticated;
grant execute on function public.can_view_billing(uuid) to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

drop policy if exists workspace_members_select on workspace_members;
create policy workspace_members_select on workspace_members
  for select to authenticated
  using (
    user_id = auth.uid()
    or (
      public.is_workspace_member(workspace_id)
      and not public.is_workspace_client(workspace_id)
    )
  );

drop policy if exists subscriptions_select on subscriptions;
create policy subscriptions_select on subscriptions
  for select to authenticated
  using (public.can_view_billing(organization_id));

drop policy if exists credit_grants_select on credit_grants;
create policy credit_grants_select on credit_grants
  for select to authenticated
  using (public.can_view_billing(organization_id));

drop policy if exists credit_ledger_select on credit_ledger;
create policy credit_ledger_select on credit_ledger
  for select to authenticated
  using (public.can_view_billing(organization_id));

alter table billing_events enable row level security;
alter table billing_events force row level security;
create policy billing_events_select on billing_events
  for select to authenticated
  using (organization_id is not null and public.can_view_billing(organization_id));

alter table workspace_invites enable row level security;
alter table workspace_invites force row level security;
create policy workspace_invites_select on workspace_invites
  for select to authenticated
  using (public.is_workspace_member(workspace_id) and not public.is_workspace_client(workspace_id));

alter table connect_links enable row level security;
alter table connect_links force row level security;
create policy connect_links_select on connect_links
  for select to authenticated
  using (public.is_workspace_member(workspace_id) and not public.is_workspace_client(workspace_id));
revoke select (token_hash) on connect_links from authenticated;

alter table approval_policies enable row level security;
alter table approval_policies force row level security;
create policy approval_policies_all on approval_policies
  for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));

alter table approval_requests enable row level security;
alter table approval_requests force row level security;
create policy approval_requests_all on approval_requests
  for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));

alter table approval_decisions enable row level security;
alter table approval_decisions force row level security;
create policy approval_decisions_select on approval_decisions
  for select to authenticated
  using (exists (
    select 1 from approval_requests r
    where r.id = approval_decisions.request_id and public.is_workspace_member(r.workspace_id)
  ));

alter table client_review_links enable row level security;
alter table client_review_links force row level security;
create policy client_review_links_select on client_review_links
  for select to authenticated
  using (exists (
    select 1 from approval_requests r
    where r.id = client_review_links.request_id and public.is_workspace_member(r.workspace_id)
  ));
revoke select (token_hash) on client_review_links from authenticated;

alter table pipelines enable row level security;
alter table pipelines force row level security;
create policy pipelines_all on pipelines
  for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));

alter table pipeline_runs enable row level security;
alter table pipeline_runs force row level security;
create policy pipeline_runs_select on pipeline_runs
  for select to authenticated
  using (exists (
    select 1 from pipelines p
    where p.id = pipeline_runs.pipeline_id and public.is_workspace_member(p.workspace_id)
  ));

alter table comments enable row level security;
alter table comments force row level security;
create policy comments_select on comments
  for select to authenticated
  using (exists (
    select 1 from social_accounts a
    where a.id = comments.social_account_id and public.is_workspace_member(a.workspace_id)
  ));

alter table conversations enable row level security;
alter table conversations force row level security;
create policy conversations_select on conversations
  for select to authenticated
  using (
    exists (
      select 1 from social_accounts a
      where a.id = conversations.social_account_id
        and public.is_workspace_member(a.workspace_id)
        and a.dm_visibility = 'workspace'
    )
    or exists (
      select 1 from social_accounts a
      where a.id = conversations.social_account_id
        and a.dm_visibility = 'connector_only'
        and a.connected_by = auth.uid()
    )
  );

alter table messages enable row level security;
alter table messages force row level security;
create policy messages_select on messages
  for select to authenticated
  using (exists (
    select 1 from conversations c
    join social_accounts a on a.id = c.social_account_id
    where c.id = messages.conversation_id
      and (
        (public.is_workspace_member(a.workspace_id) and a.dm_visibility = 'workspace')
        or (a.dm_visibility = 'connector_only' and a.connected_by = auth.uid())
      )
  ));

alter table saved_replies enable row level security;
alter table saved_replies force row level security;
create policy saved_replies_all on saved_replies
  for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));

alter table comment_automations enable row level security;
alter table comment_automations force row level security;
create policy comment_automations_all on comment_automations
  for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));

alter table automation_runs enable row level security;
alter table automation_runs force row level security;
create policy automation_runs_select on automation_runs
  for select to authenticated
  using (exists (
    select 1 from comment_automations c
    where c.id = automation_runs.automation_id and public.is_workspace_member(c.workspace_id)
  ));

alter table ugc_items enable row level security;
alter table ugc_items force row level security;
create policy ugc_items_select on ugc_items
  for select to authenticated
  using (exists (
    select 1 from social_accounts a
    where a.id = ugc_items.social_account_id and public.is_workspace_member(a.workspace_id)
  ));

alter table leads enable row level security;
alter table leads force row level security;
create policy leads_select on leads
  for select to authenticated
  using (public.is_workspace_member(workspace_id) and not public.is_workspace_client(workspace_id));

alter table analytics_daily enable row level security;
alter table analytics_daily force row level security;
create policy analytics_daily_select on analytics_daily
  for select to authenticated
  using (exists (
    select 1 from social_accounts a
    where a.id = analytics_daily.social_account_id and public.is_workspace_member(a.workspace_id)
  ));

alter table post_metrics enable row level security;
alter table post_metrics force row level security;
create policy post_metrics_select on post_metrics
  for select to authenticated
  using (exists (
    select 1 from social_accounts a
    where a.id = post_metrics.social_account_id and public.is_workspace_member(a.workspace_id)
  ));

alter table client_reports enable row level security;
alter table client_reports force row level security;
create policy client_reports_select on client_reports
  for select to authenticated
  using (public.is_workspace_member(workspace_id));
revoke select (share_token_hash) on client_reports from authenticated;

alter table competitors enable row level security;
alter table competitors force row level security;
create policy competitors_all on competitors
  for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));

alter table competitor_posts enable row level security;
alter table competitor_posts force row level security;
create policy competitor_posts_select on competitor_posts
  for select to authenticated
  using (exists (
    select 1 from competitors c
    where c.id = competitor_posts.competitor_id and public.is_workspace_member(c.workspace_id)
  ));

alter table rank_targets enable row level security;
alter table rank_targets force row level security;
create policy rank_targets_all on rank_targets
  for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));

alter table rank_records enable row level security;
alter table rank_records force row level security;
create policy rank_records_select on rank_records
  for select to authenticated
  using (exists (
    select 1 from rank_targets t
    where t.id = rank_records.target_id and public.is_workspace_member(t.workspace_id)
  ));

alter table link_pages enable row level security;
alter table link_pages force row level security;
create policy link_pages_all on link_pages
  for all to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));

alter table link_blocks enable row level security;
alter table link_blocks force row level security;
create policy link_blocks_select on link_blocks
  for select to authenticated
  using (exists (
    select 1 from link_pages p
    where p.id = link_blocks.link_page_id and public.is_workspace_member(p.workspace_id)
  ));

alter table link_events enable row level security;
alter table link_events force row level security;
create policy link_events_select on link_events
  for select to authenticated
  using (exists (
    select 1 from link_pages p
    where p.id = link_events.link_page_id and public.is_workspace_member(p.workspace_id)
  ));

alter table api_keys enable row level security;
alter table api_keys force row level security;
revoke all on table api_keys from authenticated;
grant select (id, workspace_id, owner_user_id, name, prefix, last_used_at, revoked_at, created_at) on api_keys to authenticated;
create policy api_keys_select on api_keys
  for select to authenticated
  using (
    public.is_workspace_member(workspace_id)
    and not public.is_workspace_client(workspace_id)
    and (owner_user_id = auth.uid() or exists (
      select 1 from workspace_members m
      where m.workspace_id = api_keys.workspace_id
        and m.user_id = auth.uid()
        and m.role in ('owner', 'admin')
    ))
  );

alter table api_usage_monthly enable row level security;
alter table api_usage_monthly force row level security;
create policy api_usage_select on api_usage_monthly
  for select to authenticated
  using (public.can_view_billing(organization_id));

alter table api_idempotency_keys enable row level security;
alter table api_idempotency_keys force row level security;
create policy api_idempotency_none on api_idempotency_keys
  for select to authenticated
  using (false);

alter table oauth_access_tokens enable row level security;
alter table oauth_access_tokens force row level security;
create policy oauth_tokens_none on oauth_access_tokens
  for select to authenticated
  using (false);

alter table sns_webhook_events enable row level security;
alter table sns_webhook_events force row level security;
create policy sns_webhook_none on sns_webhook_events
  for select to authenticated
  using (false);

alter table notification_preferences enable row level security;
alter table notification_preferences force row level security;
create policy notification_preferences_self on notification_preferences
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

alter table ops_events enable row level security;
alter table ops_events force row level security;
create policy ops_events_none on ops_events
  for select to authenticated
  using (false);

alter table inbox_refreshes enable row level security;
alter table inbox_refreshes force row level security;
create policy inbox_refreshes_select on inbox_refreshes
  for select to authenticated
  using (exists (
    select 1 from social_accounts a
    where a.id = inbox_refreshes.social_account_id and public.is_workspace_member(a.workspace_id)
  ));

revoke all on table public.social_tokens from authenticated;
