import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import { freshDatabase, migrationsDir } from "./harness";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** Migration safety for A, B and C: ownership, grants, definitions, rollback, idempotency. */

const rollbackDir = join(migrationsDir, "..", "rollbacks");
const rollback = (name: string) => readFileSync(join(rollbackDir, name), "utf8");
const migration = (name: string) => join(migrationsDir, name);
const ROLES = ["anon", "authenticated", "service_role", "public"] as const;

type Snap = Record<string, unknown>;

/** Full snapshot of public functions and public indexes. */
async function snapshot(c: pg.Client): Promise<Snap> {
  const fns = await c.query<Record<string, unknown>>(
    `select p.oid::regprocedure::text as sig,
            pg_get_userbyid(p.proowner) as owner,
            p.prosecdef as secdef,
            p.proconfig as config,
            md5(pg_get_functiondef(p.oid)) as def,
            has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
            has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated,
            has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role,
            (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')) as public
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' order by 1`,
  );
  const idx = await c.query<Record<string, unknown>>(
    "select indexname, indexdef from pg_indexes where schemaname = 'public' order by 1",
  );
  const trg = await c.query<Record<string, unknown>>(
    `select t.tgname, c.relname, t.tgenabled, md5(pg_get_triggerdef(t.oid)) def
       from pg_trigger t join pg_class c on c.oid = t.tgrelid
      where not t.tgisinternal and c.relnamespace = 'public'::regnamespace order by 1`,
  );
  return { fns: fns.rows, idx: idx.rows, trg: trg.rows };
}

const byKey = (rows: Record<string, unknown>[], k: string) => Object.fromEntries(rows.map((r) => [r[k] as string, r]));

const clients: pg.Client[] = [];
after(async () => {
  for (const c of clients) await c.end().catch(() => {});
});

describe("ownership and security settings are unchanged by CREATE OR REPLACE", () => {
  it("pre-A vs fully migrated: owner, SECURITY DEFINER and search_path are identical for every public function", async () => {
    const pre = await freshDatabase({ database: "tech_gamer_s_pre", stopBefore: "20261221100934" });
    const post = await freshDatabase({ database: "tech_gamer_s_post" });
    clients.push(pre, post);
    const a = byKey((await snapshot(pre)).fns as Record<string, unknown>[], "sig");
    const b = byKey((await snapshot(post)).fns as Record<string, unknown>[], "sig");
    const common = Object.keys(a).filter((k) => k in b);
    assert.ok(common.length >= 15, `expected at least 15 shared functions, got ${common.length}`);
    for (const sig of Object.keys(a)) {
      if (!(sig in b)) continue;
      assert.equal(b[sig].owner, a[sig].owner, `owner changed: ${sig}`);
      assert.equal(b[sig].secdef, a[sig].secdef, `SECURITY DEFINER changed: ${sig}`);
      assert.deepEqual(b[sig].config, a[sig].config, `search_path/config changed: ${sig}`);
    }
  });

  it("the intended definitions changed, and only those (plus the new indexes)", async () => {
    const pre = await freshDatabase({ database: "tech_gamer_s_pre2", stopBefore: "20261221100934" });
    // Pinned to the history before 20261222100000: that migration changes apply_onboarding and handle_new_user on purpose.
    const post = await freshDatabase({ database: "tech_gamer_s_post2", stopBefore: "20261222100000" });
    clients.push(pre, post);
    const a = byKey((await snapshot(pre)).fns as Record<string, unknown>[], "sig");
    const b = byKey((await snapshot(post)).fns as Record<string, unknown>[], "sig");
    const changed = Object.keys(a).filter((k) => k in b && a[k].def !== b[k].def).map((k) => k.split("(")[0]).sort();
    assert.deepEqual(changed, [
      "request_free_fire_uid_change",
      "set_my_free_fire_uid",
      "sync_player_directory",
    ]);
  });
});

describe("grants before and after", () => {
  it("only the intended EXECUTE grants changed (Migration C, and nothing else)", async () => {
    const pre = await freshDatabase({ database: "tech_gamer_s_g_pre", stopBefore: "20261221100954" });
    const post = await freshDatabase({ database: "tech_gamer_s_g_post" });
    clients.push(pre, post);
    const a = byKey((await snapshot(pre)).fns as Record<string, unknown>[], "sig");
    const b = byKey((await snapshot(post)).fns as Record<string, unknown>[], "sig");
    const diffs = Object.keys(a).filter((k) => ROLES.some((r) => {
      const key = r === "public" ? "public" : r;
      return a[k][key] !== b[k][key];
    }));
    assert.deepEqual(diffs.map((d) => d.split("(")[0]), ["guard_legal_document_versions"]);
  });
});

describe("rollback restores the pre-migration state", () => {
  it("apply A+B+C, then rollback C, B, A: functions (definition, owner, privileges) and indexes match pre-A", async () => {
    const pre = await freshDatabase({ database: "tech_gamer_r_pre", stopBefore: "20261221100934" });
    // Scoped to the pre-Milestone 4 chain: Milestone 4 has its own rollback tests.
    const post = await freshDatabase({ database: "tech_gamer_r_post", stopBefore: "20261221101031" });
    clients.push(pre, post);
    await post.query(rollback("R_C_20261221100954_revoke_legal_guard_execute.sql"));
    await post.query(rollback("R_B_20261221100947_uid_uniqueness_and_pending_guard.sql"));
    await post.query(rollback("R_A_20261221100934_directory_requires_verified_email.sql"));
    const a = await snapshot(pre);
    const b = await snapshot(post);
    assert.deepEqual(b.idx, a.idx, "indexes restored");
    assert.deepEqual(b.fns, a.fns, "function definitions and privileges restored");
    assert.deepEqual(b.trg, a.trg, "triggers restored");
  });
});

describe("rollback B does not touch future Milestone 5 objects", () => {
  it("a review function created later (sentinel) survives rollback B; pre-B state is restored", async () => {
    const pre = await freshDatabase({ database: "tech_gamer_r_b_pre", stopBefore: "20261221100947" });
    // Post = A and B applied, C not applied (so the only difference from pre is B).
    const post = await freshDatabase({ database: "tech_gamer_r_b_post", stopBefore: "20261221100954" });
    clients.push(pre, post);
    // Sentinel for the future admin-review function (not created by any migration in this repo).
    await post.query(`create function public.review_free_fire_uid_change(p_request_id uuid, p_approve boolean)
      returns text language sql as $$ select 'sentinel'::text $$`);
    await post.query(rollback("R_B_20261221100947_uid_uniqueness_and_pending_guard.sql"));
    const exists = await post.query("select 1 from pg_proc where proname = 'review_free_fire_uid_change'");
    assert.equal(exists.rowCount, 1, "future function must survive rollback B");
    const a = await snapshot(pre);
    const b = await snapshot(post);
    assert.deepEqual(b.idx, a.idx, "B indexes removed; indexes match pre-B");
    const fns = (x: Snap) => (x.fns as Record<string, unknown>[]).filter((r) => !String(r.sig).startsWith("review_free_fire_uid_change("));
    assert.deepEqual(fns(b), fns(a), "set/request restored to pre-B definitions and privileges");
  });
});

describe("idempotency and ordering", () => {
  it("re-applying A, B and C to a migrated database is a no-op (no errors, same snapshot)", async () => {
    const db = await freshDatabase({ database: "tech_gamer_idem" });
    clients.push(db);
    const before = await snapshot(db);
    await db.query(readFileSync(migration("20261221100934_directory_requires_verified_email.sql"), "utf8"));
    await db.query(readFileSync(migration("20261221100947_uid_uniqueness_and_pending_guard.sql"), "utf8"));
    await db.query(readFileSync(migration("20261221100954_revoke_legal_guard_execute.sql"), "utf8"));
    assert.deepEqual(await snapshot(db), before);
  });

  it("the real migration directory: unique, strictly ordered names, every rollback has its migration, and the Milestone 4 to Phase 3 tail order is fixed", () => {
    const files = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
    assert.ok(files.length >= 10, "expected the full migration set");
    const pattern = /^(\d{14})_[a-z0-9_]+\.sql$/;
    for (const f of files) assert.match(f, pattern, `bad migration filename: ${f}`);
    const stamps = files.map((f) => f.slice(0, 14));
    assert.equal(new Set(stamps).size, stamps.length, "migration timestamps must be unique");
    assert.deepEqual(stamps, [...stamps].sort(), "migrations must sort by timestamp");

    // Milestone 4 is the seven files after the earlier security migrations. The client-write revoke for the
    // directory view (20261221105626) follows Milestone 4, then the Milestone 5 admin files, then the Phase 3
    // roles, ownership and role-management files (20261221130000-130200), which are the current tail.
    const tail = files.slice(-20);
    assert.deepEqual(tail, [
      "20261221101031_milestone_4_registration.sql",
      "20261221101045_registration_lifecycle.sql",
      "20261221101054_registration_read_identity.sql",
      "20261221101131_registration_consent_and_hardening.sql",
      "20261221101206_squad_withdrawal_consent.sql",
      "20261221101223_public_standings.sql",
      "20261221101233_player_lookup_limiter.sql",
      "20261221105626_revoke_public_player_profiles_client_writes.sql",
      "20261221113523_milestone_5_admin_audit_foundation.sql",
      "20261221113611_milestone_5_admin_read_policies.sql",
      "20261221113658_milestone_5_admin_tournament_write_policies.sql",
      "20261221113813_milestone_5_admin_registration_search.sql",
      "20261221113922_milestone_5_tournament_audit_trigger.sql",
      "20261221113933_milestone_5_admin_dashboard_overview.sql",
      "20261221121120_milestone_5_admin_rls_recursion_and_grants.sql",
      "20261221121200_milestone_5_audit_trigger_function_grants.sql",
      "20261221130000_m5_roles_and_organisers.sql",
      "20261221130100_m5_tournament_ownership.sql",
      "20261221130200_m5_role_management_functions.sql",
      "20261222100000_guardian_email_confirmation.sql",
    ]);
    // Milestone 4 must come after every earlier security migration it depends on.
    assert.ok(files.indexOf("20261221100954_revoke_legal_guard_execute.sql") < files.indexOf("20261221101031_milestone_4_registration.sql"));
    // The view revoke must come after the migration that created the view (security_advisor_remediation).
    assert.ok(files.indexOf("20261221100925_security_advisor_remediation.sql") < files.indexOf("20261221105626_revoke_public_player_profiles_client_writes.sql"));

    // Each rollback names a real migration: R_<letter>_<migration file>.
    const rollbacks = readdirSync(rollbackDir).filter((f) => f.startsWith("R_") && f.endsWith(".sql"));
    for (const r of rollbacks) {
      const target = r.replace(/^R_[A-Z]_/, "");
      assert.ok(files.includes(target), `${r} has no migration named ${target}`);
    }
    for (const m of [
      "20261221101031_milestone_4_registration.sql",
      "20261221101045_registration_lifecycle.sql",
      "20261221101054_registration_read_identity.sql",
      "20261221101131_registration_consent_and_hardening.sql",
      "20261221101206_squad_withdrawal_consent.sql",
      "20261221101223_public_standings.sql",
      "20261221101233_player_lookup_limiter.sql",
    ]) {
      assert.ok(rollbacks.some((r) => r.endsWith(m)), `missing rollback for ${m}`);
    }
  });
});
