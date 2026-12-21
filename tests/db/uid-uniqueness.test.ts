import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import {
  createAuthUser,
  freshDatabase,
  onboardingMeta,
  publishTestLegalVersions,
} from "./harness";
import { backendPid, beginAs, openSession, waitUntilBlocked } from "./concurrency-helpers";

/** Migration 20261221100947: UID uniqueness and pending-request guard. */

type Ids = Record<"alice" | "bob" | "carol" | "frank" | "gina" | "dana" | "sam" | "eve", string>;

async function setup(db: string): Promise<{ c: pg.Client; ids: Ids }> {
  const c = await freshDatabase({ database: db });
  const q = (s: string, p?: unknown[]) => c.query(s, p);
  await publishTestLegalVersions(q);
  const ids = {} as Ids;
  ids.alice = await createAuthUser(q, { email: "alice@t.invalid", meta: onboardingMeta("Alice", "1998-05-01") });
  ids.bob = await createAuthUser(q, { email: "bob@t.invalid", meta: onboardingMeta("Bob", "1999-02-10") });
  ids.carol = await createAuthUser(q, { email: "carol@t.invalid", meta: onboardingMeta("Carol", "1995-04-04") });
  ids.frank = await createAuthUser(q, { email: "frank@t.invalid", meta: onboardingMeta("Frank", "1996-01-01") });
  ids.gina = await createAuthUser(q, { email: "gina@t.invalid", meta: onboardingMeta("Gina", "1997-01-01") });
  ids.dana = await createAuthUser(q, { email: "dana@t.invalid", verified: false, meta: onboardingMeta("Dana", "1996-06-06") });
  ids.sam = await createAuthUser(q, { email: "sam@t.invalid", meta: onboardingMeta("Sam", "1994-06-06") });
  ids.eve = await createAuthUser(q, { email: "eve@t.invalid" }); // verified, never onboarded
  await q("update public.profiles set free_fire_uid = '123456789' where id = $1", [ids.alice]);
  await q("update public.profiles set free_fire_uid = '222222222' where id = $1", [ids.bob]);
  await q("update public.profiles set free_fire_uid = '987654321' where id = $1", [ids.carol]);
  await q("update public.profiles set account_status = 'suspended' where id = $1", [ids.sam]);
  return { c, ids };
}

/** Runs a player call in its own committed-or-rolled-back session transaction. */
async function callAs<T extends pg.QueryResultRow = pg.QueryResultRow>(c: pg.Client, uid: string, sql: string, params: unknown[] = []) {
  await beginAs(c, uid);
  try {
    return await c.query<T>(sql, params);
  } finally {
    await c.query("rollback");
  }
}

async function expectErr(p: Promise<unknown>, code: string) {
  await assert.rejects(p, (err: Error) => {
    assert.match(err.message, new RegExp(`^${code}\\b`), `expected ${code}, got: ${err.message}`);
    return true;
  });
}

/**
 * Captures a call's outcome as a value the moment the call starts. A bare promise that rejects before the test awaits
 * it is reported as an unhandled rejection (the cause of the intermittent R1 failure); settling it avoids that.
 */
function settled(p: Promise<unknown>): Promise<Error | null> {
  return p.then(
    () => null,
    (err: Error) => err,
  );
}

async function expectSettledErr(p: Promise<Error | null>, code: string) {
  const err = await p;
  assert.ok(err, `expected ${code}, but the call succeeded`);
  assert.match(err.message, new RegExp(`^${code}\\b`), `expected ${code}, got: ${err.message}`);
}

describe("Migration B: indexes and preserved error behaviour", () => {
  let c: pg.Client;
  let ids: Ids;
  before(async () => ({ c, ids } = await setup("tech_gamer_b_errors")));
  after(async () => c?.end());

  it("both unique indexes exist with the expected predicates", async () => {
    const r = await c.query<{ indexname: string; indexdef: string }>(
      "select indexname, indexdef from pg_indexes where schemaname = 'public' and indexname in ('profiles_free_fire_uid_unique','uid_change_requests_one_pending_per_uid')",
    );
    assert.equal(r.rows.length, 2);
    const byName = Object.fromEntries(r.rows.map((x) => [x.indexname, x.indexdef]));
    assert.match(byName.profiles_free_fire_uid_unique, /UNIQUE INDEX .*\(free_fire_uid\) WHERE \(free_fire_uid IS NOT NULL\)/);
    assert.match(byName.uid_change_requests_one_pending_per_uid, /UNIQUE INDEX .*\(requested_uid\) WHERE \(status = 'pending'/);
  });

  it("set_my_free_fire_uid: happy path (committed), then UID_ALREADY_SET (unchanged)", async () => {
    await beginAs(c, ids.frank);
    await c.query("select set_my_free_fire_uid('555000111')");
    await c.query("commit");
    const r = await c.query("select free_fire_uid from public.profiles where id = $1", [ids.frank]);
    assert.equal(r.rows[0].free_fire_uid, "555000111");
    await expectErr(callAs(c, ids.frank, "select set_my_free_fire_uid('444555666')"), "UID_ALREADY_SET");
  });

  it("set_my_free_fire_uid: a UID owned by another player -> UID_IN_USE (committed owner)", async () => {
    await expectErr(callAs(c, ids.gina, "select set_my_free_fire_uid('987654321')"), "UID_IN_USE");
  });

  it("set_my_free_fire_uid: preserved guards (NOT_AUTHENTICATED, EMAIL_NOT_VERIFIED, INVALID_UID, ONBOARDING_INCOMPLETE, ACCOUNT_NOT_ACTIVE)", async () => {
    await assert.rejects(c.query("select set_my_free_fire_uid('444444444')"), /NOT_AUTHENTICATED/);
    await expectErr(callAs(c, ids.dana, "select set_my_free_fire_uid('444444444')"), "EMAIL_NOT_VERIFIED");
    await expectErr(callAs(c, ids.gina, "select set_my_free_fire_uid('12')"), "INVALID_UID");
    await expectErr(callAs(c, ids.eve, "select set_my_free_fire_uid('444444444')"), "ONBOARDING_INCOMPLETE");
    await expectErr(callAs(c, ids.sam, "select set_my_free_fire_uid('444444444')"), "ACCOUNT_NOT_ACTIVE");
  });

  it("request_free_fire_uid_change: UID_NOT_SET, UID_UNCHANGED, REASON_TOO_LONG, INVALID_UID preserved", async () => {
    await expectErr(callAs(c, ids.eve, "select request_free_fire_uid_change('444444444')"), "ONBOARDING_INCOMPLETE");
    await expectErr(callAs(c, ids.carol, "select request_free_fire_uid_change('987654321')"), "UID_UNCHANGED");
    await expectErr(callAs(c, ids.carol, "select request_free_fire_uid_change('12345')"), "INVALID_UID");
    await expectErr(callAs(c, ids.carol, "select request_free_fire_uid_change('444444444', $1)", ["x".repeat(501)]), "REASON_TOO_LONG");
    await expectErr(callAs(c, ids.gina, "select request_free_fire_uid_change('444444444')"), "UID_NOT_SET");
  });

  it("request_free_fire_uid_change: a UID already owned by another player -> UID_IN_USE, no row written", async () => {
    await expectErr(callAs(c, ids.bob, "select request_free_fire_uid_change('987654321')"), "UID_IN_USE");
    const n = await c.query("select count(*)::int n from public.uid_change_requests where requested_uid = '987654321'");
    assert.equal(n.rows[0].n, 0);
  });

  it("same player: second pending request -> PENDING_REQUEST_EXISTS; other player on same UID -> UID_REQUEST_PENDING", async () => {
    await beginAs(c, ids.alice);
    await c.query("select request_free_fire_uid_change('777777777', 'first')");
    await c.query("commit");
    await expectErr(callAs(c, ids.alice, "select request_free_fire_uid_change('666666666')"), "PENDING_REQUEST_EXISTS");
    await expectErr(callAs(c, ids.carol, "select request_free_fire_uid_change('777777777')"), "UID_REQUEST_PENDING");
    const n = await c.query("select count(*)::int n from public.uid_change_requests where status = 'pending'");
    assert.equal(n.rows[0].n, 1, "failed calls wrote nothing");
  });

  it("documented: a pending request does NOT reserve its UID; a player may still set it (approval re-checks)", async () => {
    await callAs(c, ids.gina, "select set_my_free_fire_uid('777777777')");
    await beginAs(c, ids.gina);
    await c.query("select set_my_free_fire_uid('777777777')");
    await c.query("commit");
    const r = await c.query("select count(*)::int n from public.profiles where free_fire_uid = '777777777'");
    assert.equal(r.rows[0].n, 1);
  });
});

describe("Migration B: two-session race tests (real locks, not sequential)", () => {
  it("R1 two players set the SAME unassigned UID concurrently: second is refused with UID_IN_USE after first commits", async () => {
    const { c, ids } = await setup("tech_gamer_b_race1");
    const B = await openSession("tech_gamer_b_race1");
    try {
      await beginAs(c, ids.frank);
      await c.query("select set_my_free_fire_uid('333000111')"); // uncommitted
      const pidB = await backendPid(B);
      await beginAs(B, ids.gina);
      const pending = settled(B.query("select set_my_free_fire_uid('333000111')"));
      await waitUntilBlocked(pidB);
      await c.query("commit");
      await expectSettledErr(pending, "UID_IN_USE");
      await B.query("rollback");
    } finally {
      await B.end();
      await c.end();
    }
  });

  it("R1b same race, first session ROLLS BACK: second succeeds (no phantom reservation)", async () => {
    const { c, ids } = await setup("tech_gamer_b_race1b");
    const B = await openSession("tech_gamer_b_race1b");
    try {
      await beginAs(c, ids.frank);
      await c.query("select set_my_free_fire_uid('333000222')");
      const pidB = await backendPid(B);
      await beginAs(B, ids.gina);
      const pending = settled(B.query("select set_my_free_fire_uid('333000222')"));
      await waitUntilBlocked(pidB);
      await c.query("rollback");
      assert.equal(await pending, null, "the second session must succeed once the first rolled back");
      await B.query("commit");
      const r = await c.query("select count(*)::int n from public.profiles where free_fire_uid = '333000222'");
      assert.equal(r.rows[0].n, 1);
    } finally {
      await B.end();
      await c.end();
    }
  });

  it("R2 two players request the SAME UID concurrently: second gets UID_REQUEST_PENDING after first commits", async () => {
    const { c, ids } = await setup("tech_gamer_b_race2");
    const B = await openSession("tech_gamer_b_race2");
    try {
      await beginAs(c, ids.alice);
      await c.query("select request_free_fire_uid_change('444000111')"); // uncommitted pending row
      const pidB = await backendPid(B);
      await beginAs(B, ids.carol);
      const pending = settled(B.query("select request_free_fire_uid_change('444000111')"));
      await waitUntilBlocked(pidB);
      await c.query("commit");
      await expectSettledErr(pending, "UID_REQUEST_PENDING");
      await B.query("rollback");
    } finally {
      await B.end();
      await c.end();
    }
  });

  it("R2b same race, first session ROLLS BACK: second request succeeds", async () => {
    const { c, ids } = await setup("tech_gamer_b_race2b");
    const B = await openSession("tech_gamer_b_race2b");
    try {
      await beginAs(c, ids.alice);
      await c.query("select request_free_fire_uid_change('444000222')");
      const pidB = await backendPid(B);
      await beginAs(B, ids.carol);
      const pending = settled(B.query("select request_free_fire_uid_change('444000222')"));
      await waitUntilBlocked(pidB);
      await c.query("rollback");
      assert.equal(await pending, null, "the second session must succeed once the first rolled back");
      await B.query("commit");
      const r = await c.query("select count(*)::int n from public.uid_change_requests where status = 'pending' and requested_uid = '444000222'");
      assert.equal(r.rows[0].n, 1);
    } finally {
      await B.end();
      await c.end();
    }
  });

  it("R3 same player fires two requests concurrently: the profile row lock serialises them -> PENDING_REQUEST_EXISTS for the second", async () => {
    const { c, ids } = await setup("tech_gamer_b_race3");
    const B = await openSession("tech_gamer_b_race3");
    try {
      await beginAs(c, ids.alice);
      await c.query("select request_free_fire_uid_change('555111000')");
      const pidB = await backendPid(B);
      await beginAs(B, ids.alice);
      const pending = settled(B.query("select request_free_fire_uid_change('555111111')"));
      await waitUntilBlocked(pidB);
      await c.query("commit");
      await expectSettledErr(pending, "PENDING_REQUEST_EXISTS");
      await B.query("rollback");
    } finally {
      await B.end();
      await c.end();
    }
  });

  it("R4 same player fires two first-time UID sets concurrently: second -> UID_ALREADY_SET after first commits", async () => {
    const { c, ids } = await setup("tech_gamer_b_race4");
    const B = await openSession("tech_gamer_b_race4");
    try {
      await beginAs(c, ids.frank);
      await c.query("select set_my_free_fire_uid('666111000')");
      const pidB = await backendPid(B);
      await beginAs(B, ids.frank);
      const pending = settled(B.query("select set_my_free_fire_uid('666111111')"));
      await waitUntilBlocked(pidB);
      await c.query("commit");
      await expectSettledErr(pending, "UID_ALREADY_SET");
      await B.query("rollback");
    } finally {
      await B.end();
      await c.end();
    }
  });
});
