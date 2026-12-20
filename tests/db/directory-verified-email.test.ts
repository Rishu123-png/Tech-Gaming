import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import { asRole, createAuthUser, freshDatabase, onboardingMeta, publishTestLegalVersions } from "./harness";

/** Migration A (20261218100700): directory publication requires a verified email. */

const dirCount = async (q: pg.Client, id: string) =>
  Number((await q.query("select count(*)::int as n from public.player_directory where id = $1", [id])).rows[0].n);

describe("Migration A: baseline (stopBefore A) shows the gap", () => {
  let pre: pg.Client;
  before(async () => {
    pre = await freshDatabase({ database: "tech_gamer_pre_a", stopBefore: "20261218100700" });
    await publishTestLegalVersions((s, p) => pre.query(s, p));
  });
  after(async () => pre?.end());

  it("pre-A: an onboarded but UNVERIFIED account is already listed in the directory", async () => {
    const id = await createAuthUser(
      (s, p) => pre.query(s, p),
      { email: "gap@test.invalid", verified: false, meta: onboardingMeta("Gap", "1998-01-01") },
    );
    assert.equal(await dirCount(pre, id), 1, "gap present before Migration A");
  });
});

describe("Migration A: post-migration behaviour", () => {
  let c: pg.Client;
  let q: (s: string, p?: unknown[]) => Promise<pg.QueryResult>;
  let verified: string;
  let unverified: string;

  before(async () => {
    c = await freshDatabase();
    q = (s, p) => c.query(s, p);
    await publishTestLegalVersions(q);
    verified = await createAuthUser(q, { email: "v@test.invalid", verified: true, meta: onboardingMeta("Vera", "1997-03-03") });
    unverified = await createAuthUser(q, { email: "u@test.invalid", verified: false, meta: onboardingMeta("Uma", "1996-04-04") });
  });
  after(async () => c?.end());

  it("onboarded but unverified account is NOT published (intended behaviour)", async () => {
    assert.equal(await dirCount(c, unverified), 0);
    assert.equal(await dirCount(c, verified), 1);
  });

  it("(a) direct profile update by an unverified player cannot publish them; column grants block privileged fields", async () => {
    // Player-level UPDATE is gated by profiles_update_own (requires verified + active): 0 rows, no publication.
    const r = await asRole(c, { role: "authenticated", uid: unverified }, (qq) =>
      qq("update public.profiles set player_name = 'Hacked' where id = $1 returning id", [unverified]),
    );
    assert.equal(r.rowCount, 0, "RLS blocks unverified self-update");
    assert.equal(await dirCount(c, unverified), 0);

    // Privileged columns are not writable by the authenticated role at all.
    for (const col of ["account_status", "onboarding_completed_at", "email_verified_at", "free_fire_uid", "role"]) {
      await assert.rejects(
        asRole(c, { role: "authenticated", uid: verified }, (qq) =>
          qq(`update public.profiles set ${col} = null where id = $1`, [verified]),
        ),
        /permission denied|policy/,
        `authenticated must not write ${col}`,
      );
    }
    assert.equal(await dirCount(c, unverified), 0, "still unpublished after privileged attempts");
  });

  it("(a) verified player self-update refreshes the existing directory row only", async () => {
    await asRole(c, { role: "authenticated", uid: verified }, async (qq) => {
      const upd = await qq("update public.profiles set player_name = 'Vera Two' where id = $1 returning id", [verified]);
      assert.equal(upd.rowCount, 1, "verified self-update allowed by RLS");
      const pid = (await qq("select public_id from public.profiles where id = $1", [verified])).rows[0].public_id;
      // H1: clients have no read access to the directory view. A savepoint keeps the transaction usable.
      await c.query("savepoint h1_denied");
      await assert.rejects(
        qq("select player_name from public.public_player_profiles where public_id = $1", [pid]),
        /permission denied/,
      );
      await c.query("rollback to savepoint h1_denied");
      // The owner (not a client role) checks the refreshed row inside the same transaction.
      await c.query("reset role");
      const row = (await c.query("select player_name from public.player_directory where public_id = $1", [pid])).rows[0];
      assert.equal(row.player_name, "Vera Two", "directory row refreshed inside the same transaction");
    });
    assert.equal(await dirCount(c, verified), 1, "still exactly one directory row after rollback");
  });

  it("(b) email verification publishes the onboarded account automatically", async () => {
    assert.equal(await dirCount(c, unverified), 0);
    await c.query("update auth.users set email_confirmed_at = now() where id = $1", [unverified]);
    assert.equal(await dirCount(c, unverified), 1, "published on verification");
  });

  it("(c) suspended account stays absent after verification", async () => {
    const id = await createAuthUser(q, { email: "s@test.invalid", verified: false, meta: onboardingMeta("Sam", "1995-05-05") });
    await c.query("update public.profiles set account_status = 'suspended' where id = $1", [id]);
    await c.query("update auth.users set email_confirmed_at = now() where id = $1", [id]);
    assert.equal(await dirCount(c, id), 0, "suspended stays out after verification");
    // Reinstating later publishes it, since verification and status are both now satisfied.
    await c.query("update public.profiles set account_status = 'active' where id = $1", [id]);
    assert.equal(await dirCount(c, id), 1);
  });

  it("(d) repeated verification updates never create duplicate directory records", async () => {
    const id = await createAuthUser(q, { email: "r@test.invalid", verified: false, meta: onboardingMeta("Rae", "1994-06-06") });
    await c.query("update auth.users set email_confirmed_at = now() where id = $1", [id]);
    const first = (await c.query("select updated_at from public.player_directory where id = $1", [id])).rows[0].updated_at;
    for (let i = 0; i < 3; i++) {
      await c.query("update auth.users set email_confirmed_at = null where id = $1", [id]);
      await c.query("update auth.users set email_confirmed_at = now() where id = $1", [id]);
    }
    assert.equal(await dirCount(c, id), 1, "exactly one directory row");
    const total = Number((await c.query("select count(*)::int as n from public.player_directory where id = $1", [id])).rows[0].n);
    assert.equal(total, 1);
    const after = (await c.query("select updated_at from public.player_directory where id = $1", [id])).rows[0].updated_at;
    assert.ok(after >= first);
  });

  it("(e) un-verification removes the listing again (the rule applies both ways)", async () => {
    await c.query("update auth.users set email_confirmed_at = null where id = $1", [verified]);
    assert.equal(await dirCount(c, verified), 0);
  });
});
