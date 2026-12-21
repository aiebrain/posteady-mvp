-- Row level security. The app server uses the service role (bypass).
-- Authenticated clients can only read rows in workspaces they belong to.
-- social_tokens are never readable by authenticated clients.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end $$;

grant usage on schema public to authenticated;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;

create or replace function public.is_workspace_member(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target and m.user_id = auth.uid()
  );
$$;

create or replace function public.can_write_workspace(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = target
      and m.user_id = auth.uid()
      and m.role in ('owner', 'admin', 'member')
  );
$$;

create or replace function public.is_org_member(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = target and m.user_id = auth.uid()
  );
$$;

create or replace function public.is_org_owner(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = target and m.user_id = auth.uid() and m.org_role = 'owner'
  );
$$;

grant execute on function public.is_workspace_member(uuid) to authenticated;
grant execute on function public.can_write_workspace(uuid) to authenticated;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.is_org_owner(uuid) to authenticated;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on table public.social_tokens from authenticated;

alter table organizations enable row level security;
alter table organization_members enable row level security;
alter table workspaces enable row level security;
alter table workspace_members enable row level security;
alter table account_groups enable row level security;
alter table social_accounts enable row level security;
alter table social_tokens enable row level security;
alter table personas enable row level security;
alter table post_groups enable row level security;
alter table posts enable row level security;
alter table publish_jobs enable row level security;
alter table posting_slots enable row level security;
alter table media_folders enable row level security;
alter table media_assets enable row level security;
alter table drafts enable row level security;
alter table draft_variants enable row level security;
alter table subscriptions enable row level security;
alter table credit_grants enable row level security;
alter table credit_ledger enable row level security;

alter table organizations force row level security;
alter table organization_members force row level security;
alter table workspaces force row level security;
alter table workspace_members force row level security;
alter table account_groups force row level security;
alter table social_accounts force row level security;
alter table social_tokens force row level security;
alter table personas force row level security;
alter table post_groups force row level security;
alter table posts force row level security;
alter table publish_jobs force row level security;
alter table posting_slots force row level security;
alter table media_folders force row level security;
alter table media_assets force row level security;
alter table drafts force row level security;
alter table draft_variants force row level security;
alter table subscriptions force row level security;
alter table credit_grants force row level security;
alter table credit_ledger force row level security;

create policy organizations_select on organizations
  for select to authenticated
  using (public.is_org_member(id));

create policy organization_members_select on organization_members
  for select to authenticated
  using (user_id = auth.uid() or public.is_org_member(organization_id));

create policy workspaces_select on workspaces
  for select to authenticated
  using (deleted_at is null and (public.is_workspace_member(id) or public.is_org_owner(organization_id)));

create policy workspace_members_select on workspace_members
  for select to authenticated
  using (user_id = auth.uid() or public.is_workspace_member(workspace_id));

create policy account_groups_select on account_groups
  for select to authenticated using (public.is_workspace_member(workspace_id));
create policy account_groups_write on account_groups
  for all to authenticated
  using (public.can_write_workspace(workspace_id))
  with check (public.can_write_workspace(workspace_id));

create policy social_accounts_select on social_accounts
  for select to authenticated using (public.is_workspace_member(workspace_id));
create policy social_accounts_write on social_accounts
  for all to authenticated
  using (public.can_write_workspace(workspace_id))
  with check (public.can_write_workspace(workspace_id));

create policy personas_select on personas
  for select to authenticated using (public.is_workspace_member(workspace_id));
create policy personas_write on personas
  for all to authenticated
  using (public.can_write_workspace(workspace_id))
  with check (public.can_write_workspace(workspace_id));

create policy post_groups_select on post_groups
  for select to authenticated using (public.is_workspace_member(workspace_id));
create policy post_groups_write on post_groups
  for all to authenticated
  using (public.can_write_workspace(workspace_id))
  with check (public.can_write_workspace(workspace_id));

create policy posts_select on posts
  for select to authenticated using (public.is_workspace_member(workspace_id));
create policy posts_insert on posts
  for insert to authenticated with check (public.can_write_workspace(workspace_id));
create policy posts_update on posts
  for update to authenticated
  using (public.can_write_workspace(workspace_id))
  with check (public.can_write_workspace(workspace_id));
create policy posts_delete on posts
  for delete to authenticated using (public.can_write_workspace(workspace_id));

create policy publish_jobs_select on publish_jobs
  for select to authenticated using (
    exists (
      select 1 from posts p
      where p.id = publish_jobs.post_id and public.is_workspace_member(p.workspace_id)
    )
  );

create policy posting_slots_select on posting_slots
  for select to authenticated using (
    exists (
      select 1 from social_accounts a
      where a.id = posting_slots.social_account_id and public.is_workspace_member(a.workspace_id)
    )
  );

create policy media_folders_all on media_folders
  for all to authenticated
  using (public.can_write_workspace(workspace_id) or public.is_workspace_member(workspace_id))
  with check (public.can_write_workspace(workspace_id));

create policy media_assets_select on media_assets
  for select to authenticated using (public.is_workspace_member(workspace_id));
create policy media_assets_write on media_assets
  for all to authenticated
  using (public.can_write_workspace(workspace_id))
  with check (public.can_write_workspace(workspace_id));

create policy drafts_select on drafts
  for select to authenticated using (public.is_workspace_member(workspace_id));
create policy drafts_write on drafts
  for all to authenticated
  using (public.can_write_workspace(workspace_id))
  with check (public.can_write_workspace(workspace_id));

create policy draft_variants_select on draft_variants
  for select to authenticated using (
    exists (
      select 1 from drafts d
      where d.id = draft_variants.draft_id and public.is_workspace_member(d.workspace_id)
    )
  );

create policy subscriptions_select on subscriptions
  for select to authenticated using (public.is_org_member(organization_id));

create policy credit_grants_select on credit_grants
  for select to authenticated using (public.is_org_member(organization_id));

create policy credit_ledger_select on credit_ledger
  for select to authenticated using (public.is_org_member(organization_id));
