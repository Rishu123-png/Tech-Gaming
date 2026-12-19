import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { asRole, createAuthUser, freshDatabase, migrationsDir, onboardingMeta, publishTestLegalVersions } from "./harness";

/**
 * Upgrade test: the state of a project that already has migrations 1–6 applied and real rows,
 * then migration 7 (`20261218100600`) is applied on top. This mirrors the hosted rollout.
 * Local PostgreSQL only; the hosted project is never touched by this suite.
 */

const MIGRATION_7 = "20261218100600_security_advisor_remediation.sql";
const UPGRADE_DB = "tech_gamer_upgrade";

let client: pg.Client;
let eventTriggersBefore: string[];
const ids: Record<"alice" | "ula" | "sam" | "carol", string> = {} as never;

before(async () => {
  client = await freshDatabase({ database: UPGRADE_DB, stopBefore: MIGRATION_7 });
  const q = (sql: string, params?: unknown[]) => client.query(sql, params);
  await publishTestLegalVersions(q);

  // Pre-upgrade data: verified, unverified, suspended and incomplete players.
  ids.alice = await createAuthUser(q, { email: "up-alice@test.invalid", meta: onboardingMeta("Upgrade Alice", "1998-05-01") });
  ids.ula = await createAuthUser(q, { email: "up-ula@test.invalid", verified: false, meta: onboardingMeta("Upgrade Ula", "2000-01-01") });
  ids.sam = await createAuthUser(q, { email: "up-sam@test.invalid", meta: onboardingMeta("Upgrade Sam", "1997-07-07") });
  await q("update public.profiles set account_status = 'suspended' where id = $1", [ids.sam]);
  ids.carol = await createAuthUser(q, { email: "up-carol@test.invalid", meta: { provider: "google" } });

  const ev = await q("select evtname from pg_event_trigger order by evtname");
  eventTriggersBefore = ev.rows.map((r) => r.evtname as string);

  // Apply migration 7 exactly as the owner would: the whole file, one run.
  await client.query(readFileSync(join(migrationsDir, MIGRATION_7), "utf8"));
});

after(async () => {
  await client?.end();
});

describe("migration 7 on a database that already holds migrations 1-6 and data", () => {
  it("does not modify any existing event trigger", async () => {
    const { rows } = await client.query("select evtname from pg_event_trigger order by evtname");
    assert.deepEqual(rows.map((r) => r.evtname), eventTriggersBefore);
  });

  it("keeps the signup trigger on auth.users and adds only the new sync triggers", async () => {
    const { rows } = await client.query<{ tgname: string; table_name: string }>(
      `select t.tgname, c.relname as table_name from pg_trigger t join pg_class c on c.oid = t.tgrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname in ('auth','public') and not t.tgisinternal and t.tgname in
          ('on_auth_user_created','sync_profile_email_verified','profiles_fill_email_verified','profiles_sync_player_directory')
        order by 1`,
    );
    assert.deepEqual(rows.map((r) => `${r.table_name}:${r.tgname}`).sort(), [
      "profiles:profiles_fill_email_verified",
      "profiles:profiles_sync_player_directory",
      "users:on_auth_user_created",
      "users:sync_profile_email_verified",
    ]);
  });

  it("backfills email_verified_at from auth.users for existing players", async () => {
    const { rows } = await client.query<{ id: string; verified: boolean }>(
      "select id, email_verified_at is not null as verified from public.profiles where id = any($1::uuid[])",
      [[ids.alice, ids.ula]],
    );
    const byId = Object.fromEntries(rows.map((r) => [r.id, r.verified]));
    assert.equal(byId[ids.alice], true);
    assert.equal(byId[ids.ula], false);
  });

  it("player_directory holds exactly the active, onboarded profiles (no others)", async () => {
    const eligible = await client.query<{ id: string }>(
      "select id from public.profiles where account_status = 'active' and onboarding_completed_at is not null order by id",
    );
    const dir = await client.query<{ id: string }>("select id from public.player_directory order by id");
    assert.deepEqual(dir.rows.map((r) => r.id), eligible.rows.map((r) => r.id));
    const present = new Set(dir.rows.map((r) => r.id));
    assert.ok(present.has(ids.alice));
    assert.ok(!present.has(ids.sam), "suspended player must not be in the directory");
    assert.ok(!present.has(ids.carol), "incomplete onboarding must not be in the directory");
  });

  it("anonymous visitors read only the public columns, and cannot read the directory's id or updated_at", async () => {
    const rows = await asRole(client, { role: "anon" }, async (q) => (await q("select * from public.public_player_profiles")).rows);
    for (const r of rows) assert.deepEqual(Object.keys(r).sort(), ["free_fire_ign", "player_name", "public_id"]);
    const names = rows.map((r) => r.player_name);
    assert.ok(names.includes("Upgrade Alice"));
    assert.ok(!names.includes("Upgrade Sam"));
    assert.ok(!names.includes("Upgrade Carol"));
    await assert.rejects(
      asRole(client, { role: "anon" }, (q) => q("select id from public.player_directory")),
      /permission denied for table player_directory/,
    );
    await assert.rejects(
      asRole(client, { role: "anon" }, (q) => q("select updated_at from public.player_directory")),
      /permission denied for table player_directory/,
    );
  });

  it("verification helper reflects the backfilled state for the caller", async () => {
    const alice = await asRole(client, { role: "authenticated", uid: ids.alice }, async (q) => (await q("select public.current_player_is_verified() as v")).rows[0].v);
    const ula = await asRole(client, { role: "authenticated", uid: ids.ula }, async (q) => (await q("select public.current_player_is_verified() as v")).rows[0].v);
    assert.equal(alice, true);
    assert.equal(ula, false);
  });

  it("a signup made after the upgrade is verified-mirrored and listed in the directory", async () => {
    await client.query("begin");
    try {
      const id = await createAuthUser(client.query.bind(client), {
        email: "up-new@test.invalid",
        meta: onboardingMeta("Upgrade New", "1999-09-09"),
      });
      const p = await client.query("select email_verified_at is not null as v from public.profiles where id = $1", [id]);
      assert.equal(p.rows[0].v, true);
      const d = await client.query("select 1 from public.player_directory where id = $1", [id]);
      assert.equal(d.rowCount, 1);
    } finally {
      await client.query("rollback");
    }
  });

  it("function signatures, SECURITY mode and EXECUTE grants match the reviewed set", async () => {
    const { rows } = await client.query<{ sig: string; prosecdef: boolean; anon: boolean; auth: boolean }>(
      `select p.oid::regprocedure::text as sig, p.prosecdef,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as auth
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname in ('is_admin','current_player_is_verified','set_my_free_fire_uid',
                            'request_free_fire_uid_change','complete_my_onboarding','apply_onboarding')
        order by 1`,
    );
    const byName = Object.fromEntries(rows.map((r) => [r.sig, r]));
    assert.deepEqual(Object.keys(byName).sort(), [
      "apply_onboarding(uuid,text,date,text,text,boolean)",
      "complete_my_onboarding(text,date,text,text,boolean)",
      "current_player_is_verified()",
      "is_admin()",
      "request_free_fire_uid_change(text,text)",
      "set_my_free_fire_uid(text)",
    ].sort());
    assert.equal(byName["is_admin()"].prosecdef, false);
    assert.equal(byName["current_player_is_verified()"].prosecdef, false);
    for (const r of rows) assert.equal(r.anon, false, `${r.sig} must not be executable by anon`);
    assert.equal(byName["apply_onboarding(uuid,text,date,text,text,boolean)"].auth, false, "internal onboarding must not be client-callable");
    assert.equal(byName["set_my_free_fire_uid(text)"].auth, true);
  });
});
