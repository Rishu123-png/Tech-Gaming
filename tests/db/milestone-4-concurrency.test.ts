import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import { freshDatabase, publishTestLegalVersions } from "./harness";
import { backendPid, beginAs, openSession, waitUntilBlocked } from "./concurrency-helpers";
import { asUser, consentSquad, expectFail, makePlayer, makeSquad, makeTournament, type Q } from "./milestone-4-helpers";

/**
 * Milestone 4 Round 10: deterministic two-session races.
 *
 * Method (the same for every test, no sleeps and no timing):
 *   1. Session A takes the contested lock and does its work inside an open transaction.
 *   2. Session B starts the competing call. Its promise is left pending.
 *   3. waitUntilBlocked() confirms, from pg_stat_activity, that B is waiting on a lock.
 *   4. A commits or rolls back. B then runs against A's committed result.
 * The outcome is therefore fixed by the lock order, not by scheduling luck.
 */

const clients: pg.Client[] = [];
after(async () => {
  for (const c of clients) await c.end().catch(() => {});
});

async function setup(db: string): Promise<{ owner: pg.Client; name: string }> {
  const owner = await freshDatabase({ database: db });
  clients.push(owner);
  await publishTestLegalVersions((s, p) => owner.query(s, p));
  return { owner, name: db };
}

/** Runs `call` in session `b` as `uid`, returns a promise for its error (or null on success). */
async function startAs(b: pg.Client, uid: string, sql: string, params: unknown[]): Promise<Error | null> {
  await beginAs(b, uid);
  return b.query(sql, params).then(
    () => null,
    (err: Error) => err,
  );
}

/** Finishes a session that ran a call: commit on success, roll back on error. */
async function finish(b: pg.Client, err: Error | null): Promise<void> {
  await b.query(err ? "rollback" : "commit");
}

/** Runs the second half of a race once B is confirmed blocked. */
async function raceOnLock(
  a: pg.Client,
  b: pg.Client,
  uidB: string,
  sqlB: string,
  paramsB: unknown[],
  aFinish: () => Promise<void>,
): Promise<Error | null> {
  const pending = startAs(b, uidB, sqlB, paramsB);
  await waitUntilBlocked(await backendPid(b));
  await aFinish();
  const err = await pending;
  await finish(b, err);
  return err;
}

describe("Round 10 concurrency: two invitations compete for the last squad seat", () => {
  it("two acceptances for the last seat: the first commits, the second gets SQUAD_FULL, the squad never exceeds four", async () => {
    const { owner, name } = await setup("tech_gamer_r10_conc_seat");
    const q: Q = (s, p) => owner.query(s, p);
    const leader = await makePlayer(owner, "seatL");
    const m1 = await makePlayer(owner, "seatM1");
    const m2 = await makePlayer(owner, "seatM2");
    const teamId = await makeSquad(owner, leader, [m1, m2], "Seat Squad");
    const p1 = await makePlayer(owner, "seatP1");
    const p2 = await makePlayer(owner, "seatP2");
    const i1 = (await asUser(owner, leader.id, "select public.invite_to_squad($1, $2) as id", [teamId, p1.publicId])).rows[0].id as string;
    const i2 = (await asUser(owner, leader.id, "select public.invite_to_squad($1, $2) as id", [teamId, p2.publicId])).rows[0].id as string;

    const a = await openSession(name);
    const b = await openSession(name);
    clients.push(a, b);
    try {
      await beginAs(a, p1.id);
      await a.query("select public.respond_to_squad_invitation($1, true)", [i1]);
      const err = await raceOnLock(a, b, p2.id, "select public.respond_to_squad_invitation($1, true)", [i2], () => a.query("commit").then(() => {}));
      assert.ok(err, "second acceptance must fail");
      assert.equal(err!.message, "SQUAD_FULL");
    } finally {
      await a.query("rollback").catch(() => {});
    }
    const count = await q("select count(*)::int as n from public.team_members where team_id = $1", [teamId]);
    assert.equal(count.rows[0].n, 4, "exactly four members");
    const pending = await q("select status from public.squad_invitations where id = $1", [i2]);
    assert.equal(pending.rows[0].status, "pending", "the losing invitation stays pending (it was not silently consumed)");
  });
});

describe("Round 10 concurrency: two squad registrations involving the same player", () => {
  it("two squads both containing player P: the second registration gets ALREADY_REGISTERED", async () => {
    const { owner, name } = await setup("tech_gamer_r10_conc_dup");
    const t = await makeTournament((s, p) => owner.query(s, p), "squad");
    const shared = await makePlayer(owner, "dupP");
    const lx = await makePlayer(owner, "dupLX");
    const ly = await makePlayer(owner, "dupLY");
    const x = [1, 2, 3].map((i) => makePlayer(owner, `dupX${i}`));
    const y = [1, 2, 3].map((i) => makePlayer(owner, `dupY${i}`));
    const xs = await Promise.all(x);
    const ys = await Promise.all(y);
    const teamX = await makeSquad(owner, lx, [...xs.slice(0, 2), shared], "Dup X");
    const teamY = await makeSquad(owner, ly, [...ys.slice(0, 2), shared], "Dup Y");
    await consentSquad(owner, t, teamX, [lx, ...xs.slice(0, 2), shared]);
    await consentSquad(owner, t, teamY, [ly, ...ys.slice(0, 2), shared]);

    const a = await openSession(name);
    const b = await openSession(name);
    clients.push(a, b);
    try {
      await beginAs(a, lx.id);
      await a.query("select public.register_squad($1, $2)", [t, teamX]);
      const err = await raceOnLock(a, b, ly.id, "select public.register_squad($1, $2)", [t, teamY], () => a.query("commit").then(() => {}));
      assert.ok(err, "second squad registration must fail");
      assert.equal(err!.message, "ALREADY_REGISTERED");
    } finally {
      await a.query("rollback").catch(() => {});
    }
    const entries = await owner.query("select count(*)::int as n from public.registrations where tournament_id = $1", [t]);
    assert.equal(entries.rows[0].n, 1, "only one entry for the shared player");
  });
});

describe("Round 10 concurrency: two withdrawals of the same entry", () => {
  it("the second withdrawal gets ALREADY_WITHDRAWN and writes no second audit event", async () => {
    const { owner, name } = await setup("tech_gamer_r10_conc_wd");
    const q: Q = (s, p) => owner.query(s, p);
    const t = await makeTournament(q, "solo");
    const p = await makePlayer(owner, "wdP");
    const { rows } = await asUser(owner, p.id, "select public.register_solo($1) as id", [t]);
    const regId = rows[0].id as string;

    const a = await openSession(name);
    const b = await openSession(name);
    clients.push(a, b);
    try {
      await beginAs(a, p.id);
      await a.query("select public.withdraw_registration($1)", [regId]);
      const err = await raceOnLock(a, b, p.id, "select public.withdraw_registration($1)", [regId], () => a.query("commit").then(() => {}));
      assert.ok(err, "second withdrawal must fail");
      assert.equal(err!.message, "ALREADY_WITHDRAWN");
    } finally {
      await a.query("rollback").catch(() => {});
    }
    const events = await q("select count(*)::int as n from public.registration_events where registration_id = $1 and event_type = 'withdrawn'", [regId]);
    assert.equal(events.rows[0].n, 1, "exactly one withdrawal event");
  });
});

describe("Round 10 concurrency: acceptance against a full squad after consent withdrawal", () => {
  it("a completed four-member withdrawal does not free a seat, so an acceptance is refused as SQUAD_FULL", async () => {
    const { owner, name } = await setup("tech_gamer_r10_conc_accept");
    const q: Q = (s, p) => owner.query(s, p);
    const t = await makeTournament(q, "squad");
    const leader = await makePlayer(owner, "accL");
    const m1 = await makePlayer(owner, "accM1");
    const m2 = await makePlayer(owner, "accM2");
    const m3 = await makePlayer(owner, "accM3");
    const teamId = await makeSquad(owner, leader, [m1, m2], "Accept Squad");
    // P is invited while the squad has three members, then the fourth seat fills.
    const p = await makePlayer(owner, "accP");
    const { rows } = await asUser(owner, leader.id, "select public.invite_to_squad($1, $2) as id", [teamId, p.publicId]);
    const inv = rows[0].id as string;
    await asUser(owner, leader.id, "select public.invite_to_squad($1, $2) as id", [teamId, m3.publicId]).then(async (r) => {
      await asUser(owner, m3.id, "select public.respond_to_squad_invitation($1, true)", [r.rows[0].id]);
    });
    await consentSquad(owner, t, teamId, [leader, m1, m2, m3]);
    const regId = (await asUser(owner, leader.id, "select public.register_squad($1, $2) as id", [t, teamId])).rows[0].id as string;

    // Round 14: a squad withdrawal needs all four members to approve. The leader's direct withdrawal is refused.
    const { rows: wr } = await asUser(owner, leader.id, "select public.request_squad_withdrawal($1) as id", [regId]);
    for (const m of [leader, m1, m2, m3]) {
      await asUser(owner, m.id, "select public.respond_to_withdrawal_request($1, true)", [wr[0].id]);
    }
    // The withdrawal does not free a seat, so the squad stays full and a new member is refused.
    await expectFail(asUser(owner, p.id, "select public.respond_to_squad_invitation($1, true)", [inv]), /SQUAD_FULL/);
    const members = await q("select count(*)::int as n from public.team_members where team_id = $1", [teamId]);
    assert.equal(members.rows[0].n, 4);
    const reg = await q("select status from public.registrations where id = $1", [regId]);
    assert.equal(reg.rows[0].status, "withdrawn");
  });
});

describe("Round 10 concurrency: registration and withdrawal at the deadline boundary", () => {
  it("a registration that waits while the deadline passes is refused on the statement-time clock", async () => {
    const { owner, name } = await setup("tech_gamer_r10_conc_deadline_reg");
    const q: Q = (s, p) => owner.query(s, p);
    const t = await makeTournament(q, "solo");
    const p = await makePlayer(owner, "dlReg");

    const a = await openSession(name);
    const b = await openSession(name);
    clients.push(a, b);
    try {
      await a.query("begin");
      await a.query("select 1 from public.tournaments where id = $1 for update", [t]);
      await a.query("update public.tournaments set registration_deadline = clock_timestamp() - interval '1 second' where id = $1", [t]);
      const err = await raceOnLock(a, b, p.id, "select public.register_solo($1)", [t], () => a.query("commit").then(() => {}));
      assert.ok(err, "registration must be refused after the deadline");
      assert.equal(err!.message, "REGISTRATION_CLOSED");
    } finally {
      await a.query("rollback").catch(() => {});
    }
    const entries = await q("select count(*)::int as n from public.registrations where tournament_id = $1", [t]);
    assert.equal(entries.rows[0].n, 0);
  });

  it("a withdrawal that waits while the deadline passes is refused on the statement-time clock", async () => {
    const { owner, name } = await setup("tech_gamer_r10_conc_deadline_wd");
    const q: Q = (s, p) => owner.query(s, p);
    const t = await makeTournament(q, "solo");
    const p = await makePlayer(owner, "dlWd");
    const { rows } = await asUser(owner, p.id, "select public.register_solo($1) as id", [t]);
    const regId = rows[0].id as string;

    const a = await openSession(name);
    const b = await openSession(name);
    clients.push(a, b);
    try {
      await a.query("begin");
      await a.query("select 1 from public.tournaments where id = $1 for update", [t]);
      await a.query("update public.tournaments set registration_deadline = clock_timestamp() - interval '1 second' where id = $1", [t]);
      const err = await raceOnLock(a, b, p.id, "select public.withdraw_registration($1)", [regId], () => a.query("commit").then(() => {}));
      assert.ok(err, "withdrawal must be refused after the deadline");
      assert.equal(err!.message, "WITHDRAWAL_CLOSED");
    } finally {
      await a.query("rollback").catch(() => {});
    }
    const status = await q("select status from public.registrations where id = $1", [regId]);
    assert.equal(status.rows[0].status, "submitted", "the entry was not withdrawn");
  });
});


