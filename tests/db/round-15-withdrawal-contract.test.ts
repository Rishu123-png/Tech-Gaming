import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import { freshDatabase, publishTestLegalVersions } from "./harness";
import { asUser, consentSquad, expectFail, makePlayer, makeSquad, makeTournament, type Player, type Q } from "./milestone-4-helpers";
import { parseWithdrawalRequests, displayStatus, decisionCounts, showDecisionButtons, callerDecision, startBlock, expiryPreview } from "../../src/lib/registration/withdrawal";
import { registrationErrorMessage, GENERIC_REGISTRATION_ERROR } from "../../src/lib/registration/errors";
import type { WithdrawalRequest } from "../../src/lib/registration/types";

/**
 * Round 15: the contract between the database and the withdrawal UI. Every test calls the real RPCs as the
 * authenticated role on real PostgreSQL, then feeds the actual output through the app's own parser and
 * display helpers. Local PostgreSQL only. These results do not describe hosted Supabase.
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

interface Squad {
  tournament: string;
  leader: Player;
  members: Player[];
  roster: Player[];
  team: string;
  reg: string;
}

async function registeredSquad(c: pg.Client, tag: string): Promise<Squad> {
  const q: Q = (s, p) => c.query(s, p);
  const tournament = await makeTournament(q, "squad");
  const leader = await makePlayer(c, `${tag}L`);
  const members = await Promise.all([1, 2, 3].map((i) => makePlayer(c, `${tag}${i}`)));
  const team = await makeSquad(c, leader, members, `Squad ${tag}`);
  const roster = [leader, ...members];
  await consentSquad(c, tournament, team, roster);
  const { rows } = await asUser(c, leader.id, "select public.register_squad($1, $2) as id", [tournament, team]);
  return { tournament, leader, members, roster, team, reg: rows[0].id as string };
}

/** The app's read path: list_my_withdrawal_requests() as the caller, parsed exactly as the page parses it. */
async function listAs(c: pg.Client, uid: string): Promise<WithdrawalRequest[]> {
  const { rows } = await asUser(c, uid, "select public.list_my_withdrawal_requests() as list");
  const parsed = parseWithdrawalRequests(rows[0].list);
  assert.equal(parsed.ok, true, "the real RPC output must pass the app's shape check");
  if (!parsed.ok) throw new Error("unreachable");
  return parsed.data;
}

async function raise(c: pg.Client, leader: Player, reg: string): Promise<string> {
  const { rows } = await asUser(c, leader.id, "select public.request_squad_withdrawal($1) as id", [reg]);
  return rows[0].id as string;
}

async function respond(c: pg.Client, m: Player, request: string, approve: boolean): Promise<string> {
  const { rows } = await asUser(c, m.id, "select public.respond_to_withdrawal_request($1, $2) as outcome", [request, approve]);
  return rows[0].outcome as string;
}

async function tableDecisions(c: pg.Client, request: string): Promise<number> {
  return (await c.query("select count(*)::int as n from public.withdrawal_decisions where request_id = $1", [request])).rows[0].n;
}

async function entryStatus(c: pg.Client, reg: string): Promise<string> {
  return (await c.query("select status from public.registrations where id = $1", [reg])).rows[0].status;
}

const NOW = () => new Date();

describe("Round 15: the leader starts a request and every member sees it", () => {
  it("the real request output parses, and carries the leader flag, four decisions and a valid expiry", async () => {
    const c = await setup("tech_gamer_r15_start");
    const s = await registeredSquad(c, "st");
    const req = await raise(c, s.leader, s.reg);
    const [row] = await listAs(c, s.leader.id);
    assert.equal(row.request_id, req);
    assert.equal(row.registration_id, s.reg);
    assert.equal(row.status, "pending");
    assert.equal(row.is_leader, true);
    assert.equal(row.can_respond, true);
    assert.equal(row.decisions.length, 4);
    assert.ok(row.decisions.every((d) => d.decision === null), "no decisions yet");
    assert.ok(row.decisions.every((d) => /^TG-\d{6}$/.test(d.public_id)), "members are shown by Player ID only");
    const created = new Date(row.created_at).getTime();
    const expires = new Date(row.expires_at).getTime();
    assert.ok(expires - created <= 72 * 3600 * 1000 + 2000, "expiry is at most 72 hours after creation");
    assert.ok(expires > Date.now(), "a new request has not expired");
  });

  it("all four members see the same request; only the leader is flagged; each sees their own decision controls", async () => {
    const c = await setup("tech_gamer_r15_see");
    const s = await registeredSquad(c, "se");
    const req = await raise(c, s.leader, s.reg);
    for (const m of s.roster) {
      const [row] = await listAs(c, m.id);
      assert.equal(row.request_id, req, "every member sees the same request");
      assert.equal(row.is_leader, m.id === s.leader.id);
      const myPid = (await c.query("select public_id from public.profiles where id = $1", [m.id])).rows[0].public_id;
      assert.equal(showDecisionButtons(row, NOW(), myPid), true, "each undecided member sees Approve and Decline");
    }
  });

  it("the leader cannot raise a second request while one is open, and the UI would show that same answer", async () => {
    const c = await setup("tech_gamer_r15_second");
    const s = await registeredSquad(c, "sc");
    await raise(c, s.leader, s.reg);
    await expectFail(asUser(c, s.leader.id, "select public.request_squad_withdrawal($1)", [s.reg]), /WITHDRAWAL_REQUEST_PENDING/);
    const requests = await listAs(c, s.leader.id);
    assert.equal(startBlock({ isLeader: true, entryStatus: "submitted", tournamentStatus: "upcoming", registrationDeadline: new Date(Date.now() + 864e5).toISOString(), requests, now: NOW() }), "open-request");
  });

  it("the expiry preview the leader sees is never later than the real expiry the database sets", async () => {
    const c = await setup("tech_gamer_r15_preview");
    const s = await registeredSquad(c, "pv");
    const { rows } = await c.query("select registration_deadline from public.tournaments where id = $1", [s.tournament]);
    const preview = expiryPreview(new Date(rows[0].registration_deadline).toISOString(), NOW());
    const req = await raise(c, s.leader, s.reg);
    const [row] = await listAs(c, s.leader.id);
    assert.equal(row.request_id, req);
    assert.ok(new Date(row.expires_at).getTime() <= preview!.getTime() + 2000, "the real expiry is capped at the preview, never beyond it");
  });
});

describe("Round 15: decisions move the request, and every member's view agrees with the table", () => {
  it("three approvals leave it pending; the fourth completes it; each step matches the real rows", async () => {
    const c = await setup("tech_gamer_r15_four");
    const s = await registeredSquad(c, "fo");
    const req = await raise(c, s.leader, s.reg);

    for (const m of s.roster.slice(0, 3)) assert.equal(await respond(c, m, req, true), "pending");
    const pending = (await listAs(c, s.roster[3].id)).find((r) => r.request_id === req)!;
    assert.equal(pending.status, "pending");
    assert.deepEqual(decisionCounts(pending), { approved: 3, declined: 0, awaiting: 1, total: 4 });
    assert.equal(await tableDecisions(c, req), 3, "the UI count matches the decision rows");
    assert.equal(await entryStatus(c, s.reg), "submitted");

    assert.equal(await respond(c, s.roster[3], req, true), "completed");
    const done = (await listAs(c, s.leader.id)).find((r) => r.request_id === req)!;
    assert.equal(done.status, "completed");
    assert.equal(displayStatus(done, NOW()), "completed");
    assert.equal(await entryStatus(c, s.reg), "withdrawn");
    assert.equal(await tableDecisions(c, req), 4);
    for (const m of s.roster) {
      const [row] = await listAs(c, m.id);
      assert.equal(row.can_respond, false, "no member can answer a completed request");
    }
  });

  it("one decline cancels it; the members who had approved see Cancelled and no controls", async () => {
    const c = await setup("tech_gamer_r15_decline");
    const s = await registeredSquad(c, "dc");
    const req = await raise(c, s.leader, s.reg);
    assert.equal(await respond(c, s.roster[1], req, true), "pending");
    assert.equal(await respond(c, s.roster[2], req, false), "cancelled");

    const [leaderView] = await listAs(c, s.leader.id);
    assert.equal(leaderView.status, "cancelled");
    assert.equal(await entryStatus(c, s.reg), "submitted");

    const [approverView] = await listAs(c, s.roster[1].id);
    const pid = (await c.query("select public_id from public.profiles where id = $1", [s.roster[1].id])).rows[0].public_id;
    assert.equal(callerDecision(approverView, pid), "approve");
    assert.equal(showDecisionButtons(approverView, NOW(), pid), false);
  });

  it("a repeated decision is refused, shows the member's recorded answer, and has a clear message", async () => {
    const c = await setup("tech_gamer_r15_dup");
    const s = await registeredSquad(c, "du");
    const req = await raise(c, s.leader, s.reg);
    assert.equal(await respond(c, s.roster[1], req, true), "pending");
    await expectFail(asUser(c, s.roster[1].id, "select public.respond_to_withdrawal_request($1, true)", [req]), /WITHDRAWAL_ALREADY_DECIDED/);
    await expectFail(asUser(c, s.roster[1].id, "select public.respond_to_withdrawal_request($1, false)", [req]), /WITHDRAWAL_ALREADY_DECIDED/);
    assert.equal(await tableDecisions(c, req), 1, "the repeat wrote nothing");
    assert.notEqual(registrationErrorMessage("WITHDRAWAL_ALREADY_DECIDED"), GENERIC_REGISTRATION_ERROR);
  });
});

describe("Round 15: outsiders, expiry and the UI's refusal paths", () => {
  it("a non-member gets an empty list and a refusal that reveals nothing", async () => {
    const c = await setup("tech_gamer_r15_outsider");
    const s = await registeredSquad(c, "ou");
    const req = await raise(c, s.leader, s.reg);
    const outsider = await makePlayer(c, "out");
    const list = await listAs(c, outsider.id);
    assert.deepEqual(list, []);
    await expectFail(asUser(c, outsider.id, "select public.respond_to_withdrawal_request($1, true)", [req]), /WITHDRAWAL_REQUEST_NOT_FOUND/);
    assert.equal(await tableDecisions(c, req), 0);
  });

  it("an expired request is shown as expired, offers no controls, and an approval is refused", async () => {
    const c = await setup("tech_gamer_r15_expired");
    const s = await registeredSquad(c, "ex");
    const req = await raise(c, s.leader, s.reg);
    await ageRequest(c, req);

    const [row] = await listAs(c, s.roster[1].id);
    assert.equal(row.status, "pending", "the table still says pending until the database closes it");
    assert.equal(displayStatus(row, NOW()), "expired", "the UI shows it as expired");
    assert.equal(row.can_respond, false, "the database itself says no response");
    const pid = (await c.query("select public_id from public.profiles where id = $1", [s.roster[1].id])).rows[0].public_id;
    assert.equal(showDecisionButtons(row, NOW(), pid), false);

    await expectFail(asUser(c, s.roster[1].id, "select public.respond_to_withdrawal_request($1, true)", [req]), /WITHDRAWAL_REQUEST_EXPIRED/);
    assert.equal(await tableDecisions(c, req), 0);
    assert.equal(await entryStatus(c, s.reg), "submitted");
  });

  it("after an expiry the leader can start a fresh request, and the old one is closed as expired", async () => {
    const c = await setup("tech_gamer_r15_restart");
    const s = await registeredSquad(c, "rs");
    const old = await raise(c, s.leader, s.reg);
    await ageRequest(c, old);
    const fresh = await raise(c, s.leader, s.reg);
    assert.notEqual(fresh, old);
    const list = await listAs(c, s.leader.id);
    const oldRow = list.find((r) => r.request_id === old)!;
    assert.equal(oldRow.status, "expired");
    assert.equal(list.find((r) => r.request_id === fresh)!.status, "pending");
  });
});

describe("Round 15: solo withdrawal and permanence are unchanged", () => {
  it("a solo entry is still withdrawn directly by its player, through the existing RPC", async () => {
    const c = await setup("tech_gamer_r15_solo");
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "solo");
    const p = await makePlayer(c, "solo");
    const { rows } = await asUser(c, p.id, "select public.register_solo($1) as id", [t]);
    const reg = rows[0].id as string;
    const entries = await asUser(c, p.id, "select public.get_my_registrations() as list");
    const mine = (entries.rows[0].list as Array<{ id: string; can_withdraw: boolean }>).find((e) => e.id === reg)!;
    assert.equal(mine.can_withdraw, true, "solo entries keep the direct withdrawal");
    await asUser(c, p.id, "select public.withdraw_registration($1)", [reg]);
    assert.equal(await entryStatus(c, reg), "withdrawn");
  });

  it("a squad leader cannot withdraw a squad directly, and the entry is never offered for direct withdrawal", async () => {
    const c = await setup("tech_gamer_r15_squad_direct");
    const s = await registeredSquad(c, "sd");
    await expectFail(asUser(c, s.leader.id, "select public.withdraw_registration($1)", [s.reg]), /SQUAD_WITHDRAWAL_REQUIRES_CONSENT/);
    const entries = await asUser(c, s.leader.id, "select public.get_my_registrations() as list");
    const mine = (entries.rows[0].list as Array<{ id: string; can_withdraw: boolean }>).find((e) => e.id === s.reg)!;
    assert.equal(mine.can_withdraw, false);
    assert.equal(await entryStatus(c, s.reg), "submitted");
  });

  it("a withdrawn squad cannot be requested again, and the UI offers no start", async () => {
    const c = await setup("tech_gamer_r15_permanent");
    const s = await registeredSquad(c, "pm");
    const req = await raise(c, s.leader, s.reg);
    for (const m of s.roster) await respond(c, m, req, true);
    assert.equal(await entryStatus(c, s.reg), "withdrawn");
    await expectFail(asUser(c, s.leader.id, "select public.request_squad_withdrawal($1)", [s.reg]), /ALREADY_WITHDRAWN/);
    const list = await listAs(c, s.leader.id);
    assert.equal(
      startBlock({ isLeader: true, entryStatus: "withdrawn", tournamentStatus: "upcoming", registrationDeadline: new Date(Date.now() + 864e5).toISOString(), requests: list, now: NOW() }),
      "withdrawn",
    );
    await expectFail(c.query("update public.registrations set status = 'submitted' where id = $1", [s.reg]), /WITHDRAWAL_IS_FINAL/);
  });
});

/** Table owner only: age a pending request past its expiry, as if its time had run out. Guards are re-enabled. */
async function ageRequest(c: pg.Client, request: string): Promise<void> {
  await c.query("alter table public.withdrawal_requests disable trigger withdrawal_requests_guard");
  try {
    await c.query(
      "update public.withdrawal_requests set created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' where id = $1",
      [request],
    );
  } finally {
    await c.query("alter table public.withdrawal_requests enable trigger withdrawal_requests_guard");
  }
}
