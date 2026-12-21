import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const root = path.resolve(__dirname, "..");

async function migrate(db: PGlite) {
  for (const file of ["0001_phase1_schema.sql", "0002_rls.sql", "0003_credit_functions.sql", "0004_phase2.sql", "0005_phase3.sql"]) {
    const sql = readFileSync(path.join(root, "supabase/migrations", file), "utf8");
    await db.exec(sql);
  }
}

const userA = "11111111-1111-4111-8111-111111111111";
const userB = "22222222-2222-4222-8222-222222222222";
const orgA = "33333333-3333-4333-8333-333333333333";
const orgB = "44444444-4444-4444-8444-444444444444";
const wsA = "55555555-5555-4555-8555-555555555555";
const wsB = "66666666-6666-4666-8666-666666666666";
const accountA = "77777777-7777-4777-8777-777777777777";
const accountB = "88888888-8888-4888-8888-888888888888";

async function seed(db: PGlite) {
  await db.exec(`
    insert into auth.users (id, email) values ('${userA}', 'a@example.com'), ('${userB}', 'b@example.com');
    insert into organizations (id, name, owner_user_id, purpose) values
      ('${orgA}', 'A', '${userA}', 'create_and_publish'),
      ('${orgB}', 'B', '${userB}', 'schedule_only');
    insert into organization_members (organization_id, user_id, org_role) values
      ('${orgA}', '${userA}', 'owner'),
      ('${orgB}', '${userB}', 'owner');
    insert into workspaces (id, organization_id, name) values
      ('${wsA}', '${orgA}', 'A ws'),
      ('${wsB}', '${orgB}', 'B ws');
    insert into workspace_members (workspace_id, user_id, role) values
      ('${wsA}', '${userA}', 'owner'),
      ('${wsB}', '${userB}', 'owner');
    insert into social_accounts (id, workspace_id, platform, platform_account_id, username, display_name) values
      ('${accountA}', '${wsA}', 'threads', 'acct-a', 'a', 'A'),
      ('${accountB}', '${wsB}', 'x', 'acct-b', 'b', 'B');
    insert into social_tokens (social_account_id, access_token_enc) values
      ('${accountA}', decode('aabb', 'hex')),
      ('${accountB}', decode('ccdd', 'hex'));
    insert into posts (workspace_id, social_account_id, body, status) values
      ('${wsA}', '${accountA}', 'A 글', 'draft'),
      ('${wsB}', '${accountB}', 'B 글', 'draft');
    insert into credit_grants (organization_id, kind, amount, remaining, expires_at) values
      ('${orgA}', 'monthly', 5, 5, now() + interval '30 days'),
      ('${orgA}', 'purchased', 9, 9, null);
  `);
}

async function asUser<T>(db: PGlite, userId: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${userId}', false)`);
  await db.exec("set role authenticated");
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

describe("postgres row level security", () => {
  it("isolates workspaces and hides social tokens from authenticated users", async () => {
    const db = new PGlite();
    await migrate(db);
    await seed(db);
    const visible = await asUser(db, userA, async () => db.query<{ body: string }>("select body from posts order by body"));
    expect(visible.rows.map((row) => row.body)).toEqual(["A 글"]);
    const workspaces = await asUser(db, userA, async () => db.query<{ name: string }>("select name from workspaces order by name"));
    expect(workspaces.rows.map((row) => row.name)).toEqual(["A ws"]);
    await expect(asUser(db, userA, async () => db.query("select access_token_enc from social_tokens"))).rejects.toThrow();
    await expect(asUser(db, userA, async () => db.query(`
      insert into posts (workspace_id, social_account_id, body, status)
      values ('${wsB}', '${accountB}', '침투', 'draft')
    `))).rejects.toThrow();
    const still = await db.query<{ body: string }>("select body from posts where body = '침투'");
    expect(still.rows).toHaveLength(0);
    await asUser(db, userA, async () => db.query(`
      update credit_grants set remaining = remaining + 100 where organization_id = '${orgA}'
    `));
    const untouched = await db.query<{ remaining: number }>(`select remaining from credit_grants where organization_id = '${orgA}' order by kind`);
    expect(untouched.rows.map((row) => row.remaining)).toEqual([5, 9]);
  });

  it("charges monthly credits before top-ups and refuses a negative balance", async () => {
    const db = new PGlite();
    await migrate(db);
    await seed(db);
    const charged = await db.query<{ charge_credits: string[] }>(`
      select public.charge_credits('${orgA}', '${wsA}', '${userA}', 'draft_from_text', 7, 'test', null) as charge_credits
    `);
    expect(charged.rows[0]?.charge_credits).toHaveLength(2);
    const grants = await db.query<{ kind: string; remaining: number }>("select kind, remaining from credit_grants where organization_id = $1 order by kind", [orgA]);
    expect(grants.rows).toEqual([
      { kind: "monthly", remaining: 0 },
      { kind: "purchased", remaining: 7 },
    ]);
    await expect(db.query(`select public.charge_credits('${orgA}', null, null, 'too_much', 100, null, null)`)).rejects.toThrow(/INSUFFICIENT_CREDITS/);
    const after = await db.query<{ remaining: number }>("select remaining from credit_grants where organization_id = $1", [orgA]);
    expect(after.rows.map((row) => row.remaining).sort()).toEqual([0, 7]);
    await expect(db.query("update credit_grants set remaining = -1 where kind = 'purchased'")).rejects.toThrow();
    const ids = await db.query<{ id: string }>("select id from credit_ledger where delta < 0");
    const refunded = await db.query<{ refund_credits: number }>(`select public.refund_credits(array[${ids.rows.map((row) => row.id).join(",")}]::bigint[]) as refund_credits`);
    expect(Number(refunded.rows[0]?.refund_credits)).toBe(ids.rows.length);
    const restored = await db.query<{ sum: string }>("select sum(remaining)::text as sum from credit_grants where organization_id = $1", [orgA]);
    expect(restored.rows[0]?.sum).toBe("14");
    const twice = await db.query<{ refund_credits: number }>(`select public.refund_credits(array[${ids.rows.map((row) => row.id).join(",")}]::bigint[]) as refund_credits`);
    expect(Number(twice.rows[0]?.refund_credits)).toBe(0);
    expect((await db.query<{ sum: string }>("select sum(remaining)::text as sum from credit_grants where organization_id = $1", [orgA])).rows[0]?.sum).toBe("14");
  });

  it("isolates phase 2 idea sources by workspace", async () => {
    const db = new PGlite();
    await migrate(db);
    await seed(db);
    await db.exec(`
      insert into idea_sources (workspace_id, source_type, url, title) values
        ('${wsA}', 'rss', 'https://a.example/feed', 'A 피드'),
        ('${wsB}', 'rss', 'https://b.example/feed', 'B 피드');
    `);
    const visible = await asUser(db, userA, async () => db.query<{ title: string }>("select title from idea_sources order by title"));
    expect(visible.rows.map((row) => row.title)).toEqual(["A 피드"]);
    await expect(asUser(db, userA, async () => db.query(`
      insert into idea_sources (workspace_id, source_type, url, title)
      values ('${wsB}', 'rss', 'https://evil.example/feed', '침투')
    `))).rejects.toThrow();
  });

  it("isolates phase 3 rows and hides client billing, member lists, and key hashes", async () => {
    const db = new PGlite();
    await migrate(db);
    await seed(db);
    const client = "99999999-9999-4999-8999-999999999999";
    await db.exec(`
      insert into auth.users (id, email) values ('${client}', 'client@example.com');
      insert into workspace_members (workspace_id, user_id, role) values ('${wsA}', '${client}', 'client');
      insert into pipelines (organization_id, workspace_id, name, collect_interval_hours) values
        ('${orgA}', '${wsA}', 'A 파이프라인', 24),
        ('${orgB}', '${wsB}', 'B 파이프라인', 24);
      insert into subscriptions (organization_id, plan_code, status) values ('${orgA}', 'pro', 'active');
      insert into api_keys (workspace_id, owner_user_id, name, prefix, key_hash) values
        ('${wsA}', '${userA}', '키', 'pk_demo', 'hash-secret');
      insert into conversations (social_account_id, platform_thread_id, participant_handle) values
        ('${accountA}', 'dm-a', 'hidden');
      update social_accounts set dm_visibility = 'hidden' where id = '${accountA}';
    `);
    const pipelines = await asUser(db, userA, async () => db.query<{ name: string }>("select name from pipelines order by name"));
    expect(pipelines.rows.map((row) => row.name)).toEqual(["A 파이프라인"]);
    const membersAsClient = await asUser(db, client, async () => db.query<{ user_id: string }>(`select user_id from workspace_members where workspace_id = '${wsA}'`));
    expect(membersAsClient.rows.map((row) => row.user_id)).toEqual([client]);
    const billing = await asUser(db, client, async () => db.query("select plan_code from subscriptions"));
    expect(billing.rows).toHaveLength(0);
    const hiddenDm = await asUser(db, userA, async () => db.query("select id from conversations"));
    expect(hiddenDm.rows).toHaveLength(0);
    await expect(asUser(db, userA, async () => db.query("select key_hash from api_keys"))).rejects.toThrow();
  });
});
