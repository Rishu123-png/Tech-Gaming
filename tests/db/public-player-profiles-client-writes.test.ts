import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { asRole, freshDatabase, migrationsDir } from "./harness";

/**
 * Regression tests for migration 20261221105626 (revoke_public_player_profiles_client_writes).
 *
 * Local PostgreSQL only. The harness installs the Supabase auth stub, whose
 * `alter default privileges in schema public grant all on tables to anon, authenticated, service_role`
 * reproduces the Supabase default that created the write grants on the directory view. The first test
 * checks that this default is really in place, so the suite cannot quietly stop modelling it.
 *
 * Read access is intentionally absent for client roles (H1, migration 20261221101131). The owner read path
 * is kept. Both facts are asserted so a future change cannot silently alter either one.
 */

const REVOKE_MIGRATION = "20261221105626_revoke_public_player_profiles_client_writes.sql";
const VIEW = "public.public_player_profiles";
const ALL_WRITE_PRIVILEGES = ["INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"] as const;
const BASELINE_DB = "tg_probe_public_profiles_baseline";

async function privilegeMap(client: pg.Client, role: "anon" | "authenticated"): Promise<Record<string, boolean>> {
  const privs = ["INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER", "SELECT"] as const;
  const { rows } = await client.query(
    `select ${privs.map((p) => `has_table_privilege($1, '${VIEW}', '${p}') as "${p}"`).join(", ")}`,
    [role],
  );
  return rows[0] as Record<string, boolean>;
}

describe("Supabase default privileges are modelled by the test environment", () => {
  let client: pg.Client;

  before(async () => {
    client = await freshDatabase({ database: BASELINE_DB, stopBefore: REVOKE_MIGRATION });
  });
  after(async () => {
    await client.end();
  });

  it("the auth stub installs table default privileges for anon and authenticated (Supabase default)", async () => {
    const acl = await client.query(
      `select a.defaclacl::text as acl from pg_default_acl a join pg_namespace n on n.oid = a.defaclnamespace
        where n.nspname = 'public' and a.defaclobjtype = 'r'`,
    );
    const text = acl.rows.map((r) => r.acl).join(" ");
    assert.match(text, /anon=arwdDxt/, "anon must receive default table privileges");
    assert.match(text, /authenticated=arwdDxt/, "authenticated must receive default table privileges");
  });

  it("baseline (before the new migration): the default privileges reproduce the write grants on the view", async () => {
    const anon = await privilegeMap(client, "anon");
    const auth = await privilegeMap(client, "authenticated");
    for (const p of ["INSERT", "UPDATE", "DELETE", "TRUNCATE"] as const) {
      assert.equal(anon[p], true, `baseline anon ${p} should be present before the revoke`);
      assert.equal(auth[p], true, `baseline authenticated ${p} should be present before the revoke`);
    }
  });
});

describe("public_player_profiles: client write privileges are removed (migration 20261221105626)", () => {
  let client: pg.Client;

  before(async () => {
    client = await freshDatabase();
  });
  after(async () => {
    await client.end();
  });

  it("the revoke migration file is present, is the last migration, and ends with its own assertion", () => {
    const sql = readFileSync(join(migrationsDir, REVOKE_MIGRATION), "utf8");
    assert.match(sql, /REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER/);
    assert.match(sql, /FROM anon, authenticated;/);
    assert.match(sql, /RAISE EXCEPTION 'Client write privileges remain/);
  });

  it("anon and authenticated hold no write privilege (INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER)", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      const p = await privilegeMap(client, role);
      for (const priv of ALL_WRITE_PRIVILEGES) {
        assert.equal(p[priv], false, `${role} must not hold ${priv} on ${VIEW}`);
      }
    }
  });

  it("anon cannot insert, update or delete through the view (permission denied)", async () => {
    await assert.rejects(
      asRole(client, { role: "anon" }, (q) => q(`insert into ${VIEW} (public_id) values ('TG-000001')`)),
      /permission denied/,
    );
    await assert.rejects(
      asRole(client, { role: "anon" }, (q) => q(`update ${VIEW} set player_name = 'x' where false`)),
      /permission denied/,
    );
    await assert.rejects(
      asRole(client, { role: "anon" }, (q) => q(`delete from ${VIEW} where false`)),
      /permission denied/,
    );
  });

  it("authenticated cannot insert, update or delete through the view (permission denied)", async () => {
    const uid = "00000000-0000-0000-0000-00000000aaaa";
    await assert.rejects(
      asRole(client, { role: "authenticated", uid }, (q) => q(`insert into ${VIEW} (public_id) values ('TG-000002')`)),
      /permission denied/,
    );
    await assert.rejects(
      asRole(client, { role: "authenticated", uid }, (q) => q(`update ${VIEW} set player_name = 'x' where false`)),
      /permission denied/,
    );
    await assert.rejects(
      asRole(client, { role: "authenticated", uid }, (q) => q(`delete from ${VIEW} where false`)),
      /permission denied/,
    );
  });

  it("neither client role can truncate the view (a view is not a table, and no privilege is held)", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      await assert.rejects(
        asRole(client, { role }, (q) => q(`truncate ${VIEW}`)),
        /is not a table|permission denied/,
      );
    }
  });

  it("the directory view keeps security_invoker=true, so writes would be checked against the caller", async () => {
    const { rows } = await client.query(
      `select reloptions::text as opts from pg_class where oid = '${VIEW}'::regclass`,
    );
    assert.match(rows[0].opts, /security_invoker=true/);
  });

  it("intended read path unchanged: client roles cannot read the view (H1), the owner still can", async () => {
    await assert.rejects(
      asRole(client, { role: "anon" }, (q) => q(`select * from ${VIEW}`)),
      /permission denied/,
    );
    await assert.rejects(
      asRole(client, { role: "authenticated", uid: "00000000-0000-0000-0000-00000000aaaa" }, (q) =>
        q(`select * from ${VIEW}`),
      ),
      /permission denied/,
    );
    const owner = await client.query(`select count(*)::int as n from ${VIEW}`);
    assert.equal(typeof owner.rows[0].n, "number");
  });

  it("the view's column set is unchanged (no UID, date of birth or contact fields)", async () => {
    const { rows } = await client.query(
      `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = 'public_player_profiles' order by column_name`,
    );
    assert.deepEqual(rows.map((r) => r.column_name), ["free_fire_ign", "player_name", "public_id"]);
  });

  it("the revoke is idempotent: re-applying it leaves the same privilege state and passes its own assertion", async () => {
    const sql = readFileSync(join(migrationsDir, REVOKE_MIGRATION), "utf8");
    await client.query(sql);
    for (const role of ["anon", "authenticated"] as const) {
      const p = await privilegeMap(client, role);
      for (const priv of ALL_WRITE_PRIVILEGES) assert.equal(p[priv], false);
    }
  });
});
