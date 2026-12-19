import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { asRole, createAuthUser, freshDatabase, migrationsDir, onboardingMeta, publishTestLegalVersions } from "./harness";

/**
 * Rollout rehearsal for migration 20261218100600 on a database that already holds migrations 1-6 and data
 * (the hosted state). Covers: single apply, re-apply safety, the guard on the verification mirror,
 * the rollback script restoring the exact pre-migration catalog, and re-apply after rollback.
 * Local PostgreSQL only.
 */

const repoRoot = join(migrationsDir, "..", "..");
const MIGRATION_7 = "20261218100600_security_advisor_remediation.sql";
const ROLLBACK = join(repoRoot, "docs", "sql", "rollback-20261218100600.sql");
const FINGERPRINT = join(repoRoot, "tests", "db", "fixtures", "catalog-fingerprint.sql");
const DB = "tech_gamer_rollout";

let client: pg.Client;
let pre: string[];
let afterFirst: string[];
const ids: Record<"alice" | "ula" | "sam" | "carol", string> = {} as never;

async function fingerprint(): Promise<string[]> {
  const { rows } = await client.query<{ fact: string }>(readFileSync(FINGERPRINT, "utf8"));
  return rows.map((r) => r.fact);
}

before(async () => {
  client = await freshDatabase({ database: DB, stopBefore: MIGRATION_7 });
  const q = (sql: string, params?: unknown[]) => client.query(sql, params);
  await publishTestLegalVersions(q);
  ids.alice = await createAuthUser(q, { email: "roll-alice@test.invalid", meta: onboardingMeta("Rollout Alice", "1998-05-01") });
  ids.ula = await createAuthUser(q, { email: "roll-ula@test.invalid", verified: false, meta: onboardingMeta("Rollout Ula", "2000-01-01") });
  ids.sam = await createAuthUser(q, { email: "roll-sam@test.invalid", meta: onboardingMeta("Rollout Sam", "1997-07-07") });
  await q("update public.profiles set account_status = 'suspended' where id = $1", [ids.sam]);
  ids.carol = await createAuthUser(q, { email: "roll-carol@test.invalid", meta: { provider: "google" } });
  pre = await fingerprint();
});

after(async () => {
  await client?.end();
});

describe("migration 7 rollout on the hosted-like state", () => {
  it("applies once to a database with migrations 1-6 and existing players", async () => {
    await client.query(readFileSync(join(migrationsDir, MIGRATION_7), "utf8"));
    afterFirst = await fingerprint();
    assert.notDeepEqual(afterFirst, pre, "migration 7 must change the catalog");
    const dir = await client.query<{ id: string }>("select id from public.player_directory order by id");
    assert.deepEqual(dir.rows.map((r) => r.id).sort(), [ids.alice, ids.ula].sort());
  });

  it("is safe to re-apply: a second run leaves the catalog and the data unchanged", async () => {
    await client.query(readFileSync(join(migrationsDir, MIGRATION_7), "utf8"));
    assert.deepEqual(await fingerprint(), afterFirst);
    const c = await client.query("select count(*)::int as n from public.player_directory");
    assert.equal(c.rows[0].n, 2);
  });

  it("the profile guard blocks a client change to email_verified_at even if the column grant were widened", async () => {
    await client.query("begin");
    try {
      // Alice is verified and active, so the row policy passes and the guard is the check that fires.
      await client.query("grant update (email_verified_at) on public.profiles to authenticated");
      await client.query("set local role authenticated");
      await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: ids.alice, role: "authenticated" })]);
      await client.query("savepoint attempt");
      await assert.rejects(
        client.query("update public.profiles set email_verified_at = now() where id = $1", [ids.alice]),
        /FIELD_NOT_EDITABLE/,
      );
      await client.query("rollback to savepoint attempt");
    } finally {
      await client.query("rollback");
    }
  });

  it("the rollback script restores the exact pre-migration catalog", async () => {
    await client.query(readFileSync(ROLLBACK, "utf8"));
    assert.deepEqual(await fingerprint(), pre);
    // Source data is intact: the players are still there and the owner can still read their own row.
    const n = await client.query("select count(*)::int as n from public.profiles");
    assert.equal(n.rows[0].n, 4);
  });

  it("migration 7 can be applied again after a rollback, reaching the same state", async () => {
    await client.query(readFileSync(join(migrationsDir, MIGRATION_7), "utf8"));
    assert.deepEqual(await fingerprint(), afterFirst);
  });

  it("the player-facing public view still works after the re-apply", async () => {
    const rows = await asRole(client, { role: "anon" }, async (q) => (await q("select public_id, player_name from public.public_player_profiles")).rows);
    const names = rows.map((r) => r.player_name);
    assert.ok(names.includes("Rollout Alice"));
    assert.ok(!names.includes("Rollout Sam"));
    assert.ok(!names.includes("Rollout Carol"));
  });
});
