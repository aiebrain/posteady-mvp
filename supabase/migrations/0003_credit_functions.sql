-- Monthly grants are spent before purchased top-ups.
-- Within a kind, the soonest expiry is spent first.
-- The balance check and the updates run in one transaction with row locks.

create or replace function public.charge_credits(
  p_org uuid,
  p_workspace uuid,
  p_user uuid,
  p_action text,
  p_cost int,
  p_ref_type text,
  p_ref_id uuid
) returns bigint[]
language plpgsql
as $$
declare
  rec record;
  need int := p_cost;
  take int;
  total int;
  ledger_id bigint;
  ids bigint[] := array[]::bigint[];
begin
  if p_cost is null or p_cost <= 0 then
    raise exception 'INVALID_COST';
  end if;

  perform 1
  from public.credit_grants
  where organization_id = p_org
  for update;

  select coalesce(sum(remaining), 0) into total
  from public.credit_grants
  where organization_id = p_org
    and remaining > 0
    and (expires_at is null or expires_at > now());

  if total < p_cost then
    raise exception 'INSUFFICIENT_CREDITS';
  end if;

  for rec in
    select id, remaining
    from public.credit_grants
    where organization_id = p_org
      and remaining > 0
      and (expires_at is null or expires_at > now())
    order by case kind
        when 'monthly' then 0
        when 'trial' then 1
        when 'refund' then 2
        else 3
      end,
      expires_at asc nulls last,
      id
  loop
    exit when need = 0;
    take := least(rec.remaining, need);
    update public.credit_grants
      set remaining = remaining - take
      where id = rec.id
        and remaining >= take;
    if not found then
      raise exception 'INSUFFICIENT_CREDITS';
    end if;

    insert into public.credit_ledger (
      organization_id, workspace_id, user_id, action, delta, grant_id, ref_type, ref_id, status
    ) values (
      p_org, p_workspace, p_user, p_action, -take, rec.id, p_ref_type, p_ref_id, 'charged'
    ) returning id into ledger_id;
    ids := array_append(ids, ledger_id);
    need := need - take;
  end loop;

  if need <> 0 then
    raise exception 'INSUFFICIENT_CREDITS';
  end if;
  return ids;
end;
$$;

create or replace function public.refund_credits(p_ledger_ids bigint[])
returns int
language plpgsql
as $$
declare
  rec record;
  restored int := 0;
begin
  for rec in
    select *
    from public.credit_ledger
    where id = any(p_ledger_ids)
      and status = 'charged'
      and delta < 0
    for update
  loop
    if rec.grant_id is not null then
      update public.credit_grants
        set remaining = least(amount, remaining + abs(rec.delta))
        where id = rec.grant_id;
    end if;
    update public.credit_ledger set status = 'refunded' where id = rec.id;
    insert into public.credit_ledger (
      organization_id, workspace_id, user_id, action, delta, grant_id, ref_type, ref_id, status
    ) values (
      rec.organization_id, rec.workspace_id, rec.user_id, rec.action || '_refund',
      abs(rec.delta), rec.grant_id, rec.ref_type, rec.ref_id, 'refunded'
    );
    restored := restored + 1;
  end loop;
  return restored;
end;
$$;

revoke all on function public.charge_credits(uuid, uuid, uuid, text, int, text, uuid) from public;
revoke all on function public.refund_credits(bigint[]) from public;
