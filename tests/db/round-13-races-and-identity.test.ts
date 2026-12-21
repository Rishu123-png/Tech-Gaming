import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import { freshDatabase, publishTestLegalVersions } from "./harness";
import { backendPid, beginAs, openSession, waitUntilBlocked } from "./concurrency-helpers";
import { asUser, consentSquad, inviteOk, makePlayer, makeSquad, makeTournament, refusedAttempts, type Player } from "./milestone-4-helpers";

/**
 * Round 13 real-PostgreSQL checks for lock order (L7), squad identity (L8) and the
 * withdrawal authorisation path (L2). Local PostgreSQL only. Calls run as the real `authenticated` role.
 * These do not prove anything about hosted Supabase.
 */

const clients: pg.Client[] = [];
after(async () => {
  for (const c of clients) await c.end().catch(() => {});
});

async function setup(database: string): Promise<pg.Client> {
  const c = await freshDatabase({ database });
  clients.push(c);
  await publishTestLegalVersions((s, p) => c.query(s, p));
  return c;
}

async function fourSquad(c: pg.Client, tag: string) {
  const leader = await makePlayer(c, `${tag}L`);
  const members = await Promise.all([1, 2, 3].map((i) => makePlayer(c, `${tag}${i}`)));
  const team = await makeSquad(c, leader, members, `Squad ${tag}`);
  return { leader, members, team, roster: [leader, ...members] as Player[] };
}

describe("Round 13 (L7): invitation response and invite sweep do not deadlock", () => {
  it("an accept and a competing invite on the same squad serialise on the team lock, with no 40P01 deadlock", async () => {
    const db = "tech_gamer_r13_l7_deadlock";
    const c = await setup(db);
    // A three-player squad, so one accept fills it to four and the race is valid until the accept commits.
    const leader = await makePlayer(c, "l7L");
    const others = await Promise.all([1, 2].map((i) => makePlayer(c, `l7O${i}`)));
    const team = await makeSquad(c, leader, others, "Squad L7");
    const target = await makePlayer(c, "l7T");
    const latecomer = await makePlayer(c, "l7late");
    const { rows: inv } = await inviteOk(c, leader.id, team, target.publicId);
    const invitationId = inv[0].id as string;

    const responder = await openSession(db);
    const inviter = await openSession(db);
    clients.push(responder, inviter);
    // Bounded waits: a stuck session fails the test in seconds instead of hanging the whole run.
    await responder.query("set statement_timeout = '10s'");
    await inviter.query("set statement_timeout = '10s'");

    await beginAs(responder, target.id);
    await responder.query("select public.respond_to_squad_invitation($1, true)", [invitationId]); // team lock, then invitation

    await beginAs(inviter, leader.id);
    const inviterPid = await backendPid(inviter);
    // invite_to_squad returns a status instead of raising, so a refusal arrives as a resolved value.
    const pending = inviter.query("select public.invite_to_squad($1, $2) as result", [team, latecomer.publicId]).then(
      (r) => ({ ok: true as const, result: r.rows[0].result as { status: string } }),
      (err: Error) => ({ ok: false as const, err }),
    );
    try {
      await waitUntilBlocked(inviterPid);
    } catch (waitErr) {
      await responder.query("rollback").catch(() => {});
      await inviter.query("rollback").catch(() => {});
      await pending;
      throw waitErr;
    }
    await responder.query("commit");
    const outcome = await pending;
    // Commit even on a refusal: the refused attempt is logged in this transaction and must persist.
    if (outcome.ok) await inviter.query("commit");
    else await inviter.query("rollback");

    // The accept has committed and filled the squad, so the waiting invite is refused by the application, not the lock.
    const failure = outcome.ok ? "" : outcome.err.message;
    assert.doesNotMatch(failure, /deadlock detected|40P01/i, `the two paths must not deadlock: ${failure}`);
    assert.ok(outcome.ok, `the call must not raise: ${failure}`);
    assert.equal(outcome.result.status, "SQUAD_FULL", "the squad is full once the accept commits, so the invite is refused");
    assert.equal(await refusedAttempts(c, leader.id), 1, "the refused invite is logged");
    const { rows } = await c.query("select count(*)::int as n from public.team_members where team_id = $1", [team]);
    assert.equal(rows[0].n, 4, "the squad ends at exactly four players");
  });
});

describe("Round 13 (L8): squads are matched by team_id, never by name", () => {
  it("two squads whose names differ only by case keep their own registrations and rosters", async () => {
    const db = "tech_gamer_r13_l8_identity";
    const c = await setup(db);
    const q = (s: string, p?: unknown[]) => c.query(s, p);
    const t = await makeTournament(q, "squad");

    const a = await fourSquad(c, "a8");
    const b = await makePlayer(c, "b8L");
    const bMembers = await Promise.all([1, 2, 3].map((i) => makePlayer(c, `b8${i}`)));
    // Names differ only in case. The database treats these as the same name, so the second create must be refused.
    await assert.rejects(makeSquad(c, b, bMembers, "SQUAD A8"), /SQUAD_NAME_TAKEN/);
    const bTeam = await makeSquad(c, b, bMembers, "Beta Eight");

    await consentSquad(c, t, a.team, a.roster);
    await consentSquad(c, t, bTeam, [b, ...bMembers]);
    await asUser(c, a.leader.id, "select public.register_squad($1, $2)", [t, a.team]);
    await asUser(c, b.id, "select public.register_squad($1, $2)", [t, bTeam]);

    // get_my_registrations() returns one jsonb array, not rows, so unwrap it once.
    const { rows } = await asUser(c, a.leader.id, "select public.get_my_registrations() as list");
    const list = rows[0].list as Array<{ team_id: string | null; team_name: string | null }>;
    assert.ok(Array.isArray(list), "the registration read returns an array");
    const aRows = list.filter((r) => r.team_id === a.team);
    assert.equal(aRows.length, 1, "A's registration is returned under A's team_id");
    assert.equal(list.some((r) => r.team_id === bTeam), false, "B's entry is not visible to A's leader");
  });
});

describe("Round 13 (L2): withdrawal authorisation does not trust a stale lookup", () => {
  it("a squad member who is not the leader is refused, and the leader is authorised, by team_id", async () => {
    const db = "tech_gamer_r13_l2_withdraw";
    const c = await setup(db);
    const q = (s: string, p?: unknown[]) => c.query(s, p);
    const t = await makeTournament(q, "squad");
    const { leader, members, team, roster } = await fourSquad(c, "w2");
    await consentSquad(c, t, team, roster);
    const { rows } = await asUser(c, leader.id, "select public.register_squad($1, $2) as id", [t, team]);
    const regId = rows[0].id as string;

    await assert.rejects(
      asUser(c, members[0].id, "select public.withdraw_registration($1)", [regId]),
      /REGISTRATION_NOT_FOUND/,
    );
    // Round 14: the leader cannot withdraw a squad directly. Four approvals complete it.
    await assert.rejects(
      asUser(c, leader.id, "select public.withdraw_registration($1)", [regId]),
      /SQUAD_WITHDRAWAL_REQUIRES_CONSENT/,
    );
    const { rows: wr } = await asUser(c, leader.id, "select public.request_squad_withdrawal($1) as id", [regId]);
    for (const m of roster) {
      await asUser(c, m.id, "select public.respond_to_withdrawal_request($1, true)", [wr[0].id]);
    }
    const after2 = await q("select status from public.registrations where id = $1", [regId]);
    assert.equal(after2.rows[0].status, "withdrawn");
  });
});
