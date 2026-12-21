import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { freshDatabase, migrationsDir, publishTestLegalVersions } from "./harness";
import { backendPid, beginAs, openSession, waitUntilBlocked } from "./concurrency-helpers";
import { asUser, consentSquad, expectFail, makePlayer, makeSquad, makeTournament, type Player, type Q } from "./milestone-4-helpers";

/**
 * Round 14: four-member consent for squad withdrawal. Local PostgreSQL only; calls run as the real
 * `authenticated` role. These results do not describe hosted Supabase.
 */

const rollbackDir = join(migrationsDir, "..", "rollbacks");
const rollback = (name: string) => readFileSync(join(rollbackDir, name), "utf8");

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
  members: Player[]; // the three non-leaders
  team: string;
  reg: string;
  roster: Player[]; // all four, leader first
}

/** A squad of four, every member consented, and the squad registered. */
async function registeredSquad(c: pg.Client, tag: string): Promise<Squad> {
  const q: Q = (s, p) => c.query(s, p);
  const tournament = await makeTournament(q, "squad");
  const leader = await makePlayer(c, `${tag}L`);
  const members = await Promise.all([1, 2, 3].map((i) => makePlayer(c, `${tag}${i}`)));
  const team = await makeSquad(c, leader, members, `Squad ${tag}`);
  const roster = [leader, ...members];
  await consentSquad(c, tournament, team, roster);
  const { rows } = await asUser(c, leader.id, "select public.register_squad($1, $2) as id", [tournament, team]);
  return { tournament, leader, members, team, reg: rows[0].id as string, roster };
}

async function raiseRequest(c: pg.Client, leader: Player, reg: string): Promise<string> {
  const { rows } = await asUser(c, leader.id, "select public.request_squad_withdrawal($1) as id", [reg]);
  return rows[0].id as string;
}

async function decide(c: pg.Client, member: Player, request: string, approve: boolean): Promise<string> {
  const { rows } = await asUser(c, member.id, "select public.respond_to_withdrawal_request($1, $2) as outcome", [request, approve]);
  return rows[0].outcome as string;
}

async function entryStatus(c: pg.Client, reg: string): Promise<string> {
  return (await c.query("select status from public.registrations where id = $1", [reg])).rows[0].status;
}

async function requestStatus(c: pg.Client, request: string): Promise<string> {
  return (await c.query("select status from public.withdrawal_requests where id = $1", [request])).rows[0].status;
}

async function countEvents(c: pg.Client, reg: string, type: string): Promise<number> {
  return (await c.query("select count(*)::int as n from public.registration_events where registration_id = $1 and event_type = $2", [reg, type])).rows[0].n;
}

/**
 * Holder takes locks and stays open; the racer runs a call that must wait; the holder commits; then the
 * racer's outcome is returned. The racer's pid is read before its blocking statement starts, because a
 * busy client cannot answer a pid query.
 */
async function raceAfterHolder(
  db: string,
  holder: { uid: string; sql: string; params: unknown[] },
  racer: { uid: string; sql: string; params: unknown[] },
): Promise<{ holder: Record<string, unknown>; racer: { ok: true; row: Record<string, unknown> } | { ok: false; err: Error } }> {
  const a = await openSession(db);
  const b = await openSession(db);
  clients.push(a, b);
  await a.query("set statement_timeout = '10s'");
  await b.query("set statement_timeout = '10s'");

  await beginAs(a, holder.uid);
  const held = await a.query(holder.sql, holder.params);

  await beginAs(b, racer.uid);
  const racerPid = await backendPid(b);
  const pending = b.query(racer.sql, racer.params).then(
    (r) => ({ ok: true as const, row: r.rows[0] as Record<string, unknown> }),
    (err: Error) => ({ ok: false as const, err }),
  );
  await waitUntilBlocked(racerPid);
  await a.query("commit");
  const outcome = await pending;
  if (outcome.ok) await b.query("commit");
  else await b.query("rollback").catch(() => {});
  return { holder: held.rows[0] as Record<string, unknown>, racer: outcome };
}

describe("Round 14: a squad withdrawal completes only with all four approvals", () => {
  it("all four approve: the withdrawal completes, the entry is withdrawn, and the event is recorded", async () => {
    const c = await setup("tech_gamer_r14_all_four");
    const s = await registeredSquad(c, "a4");
    const req = await raiseRequest(c, s.leader, s.reg);
    assert.deepEqual(
      [await decide(c, s.roster[0], req, true), await decide(c, s.roster[1], req, true), await decide(c, s.roster[2], req, true)],
      ["pending", "pending", "pending"],
    );
    assert.equal(await decide(c, s.roster[3], req, true), "completed");
    assert.equal(await entryStatus(c, s.reg), "withdrawn");
    assert.equal(await requestStatus(c, req), "completed");
    assert.equal(await countEvents(c, s.reg, "withdrawn"), 1);
  });

  it("three approve and the fourth has not answered: the request stays pending and nothing changes", async () => {
    const c = await setup("tech_gamer_r14_three");
    const s = await registeredSquad(c, "a3");
    const req = await raiseRequest(c, s.leader, s.reg);
    for (const m of s.roster.slice(0, 3)) assert.equal(await decide(c, m, req, true), "pending");
    assert.equal(await entryStatus(c, s.reg), "submitted");
    assert.equal(await requestStatus(c, req), "pending");
    assert.equal(await countEvents(c, s.reg, "withdrawn"), 0);
  });

  it("one decline cancels the request; the entry stays registered; a later answer is refused", async () => {
    const c = await setup("tech_gamer_r14_decline");
    const s = await registeredSquad(c, "dc");
    const req = await raiseRequest(c, s.leader, s.reg);
    assert.equal(await decide(c, s.roster[0], req, true), "pending");
    assert.equal(await decide(c, s.roster[1], req, false), "cancelled");
    assert.equal(await entryStatus(c, s.reg), "submitted");
    assert.equal(await requestStatus(c, req), "cancelled");
    await expectFail(asUser(c, s.roster[2].id, "select public.respond_to_withdrawal_request($1, true)", [req]), /WITHDRAWAL_REQUEST_CLOSED/);
    // A cancelled request does not block a fresh one.
    const next = await raiseRequest(c, s.leader, s.reg);
    assert.notEqual(next, req);
  });

  it("a member who declines cannot be overruled by three approvals", async () => {
    const c = await setup("tech_gamer_r14_decline_first");
    const s = await registeredSquad(c, "df");
    const req = await raiseRequest(c, s.leader, s.reg);
    assert.equal(await decide(c, s.roster[3], req, false), "cancelled");
    await expectFail(asUser(c, s.roster[0].id, "select public.respond_to_withdrawal_request($1, true)", [req]), /WITHDRAWAL_REQUEST_CLOSED/);
    assert.equal(await entryStatus(c, s.reg), "submitted");
  });
});

describe("Round 14: duplicate, replayed and concurrent decisions", () => {
  it("a repeated approval is refused and records one decision", async () => {
    const c = await setup("tech_gamer_r14_duplicate");
    const s = await registeredSquad(c, "du");
    const req = await raiseRequest(c, s.leader, s.reg);
    assert.equal(await decide(c, s.roster[1], req, true), "pending");
    await expectFail(asUser(c, s.roster[1].id, "select public.respond_to_withdrawal_request($1, true)", [req]), /WITHDRAWAL_ALREADY_DECIDED/);
    await expectFail(asUser(c, s.roster[1].id, "select public.respond_to_withdrawal_request($1, false)", [req]), /WITHDRAWAL_ALREADY_DECIDED/);
    const { rows } = await c.query("select count(*)::int as n from public.withdrawal_decisions where request_id = $1 and player_id = $2", [req, s.roster[1].id]);
    assert.equal(rows[0].n, 1);
  });

  it("two simultaneous approvals by the same member record exactly one decision", async () => {
    const db = "tech_gamer_r14_dup_race";
    const c = await setup(db);
    const s = await registeredSquad(c, "dr");
    const req = await raiseRequest(c, s.leader, s.reg);
    const m = s.roster[2];
    const result = await raceAfterHolder(
      db,
      { uid: m.id, sql: "select public.respond_to_withdrawal_request($1, true) as outcome", params: [req] },
      { uid: m.id, sql: "select public.respond_to_withdrawal_request($1, true) as outcome", params: [req] },
    );
    assert.equal(result.holder.outcome, "pending", "the first approval is recorded and leaves three to answer");
    assert.equal(result.racer.ok, false, "the second approval must not succeed");
    if (!result.racer.ok) assert.match(result.racer.err.message, /WITHDRAWAL_ALREADY_DECIDED/);
    const { rows } = await c.query("select count(*)::int as n from public.withdrawal_decisions where request_id = $1", [req]);
    assert.equal(rows[0].n, 1);
  });

  it("two final approvals at the same time complete the withdrawal exactly once", async () => {
    const db = "tech_gamer_r14_final_race";
    const c = await setup(db);
    const s = await registeredSquad(c, "fr");
    const req = await raiseRequest(c, s.leader, s.reg);
    assert.equal(await decide(c, s.roster[0], req, true), "pending");
    assert.equal(await decide(c, s.roster[1], req, true), "pending");

    // The third approval holds the request lock. The fourth waits, then counts all four under a fresh snapshot.
    const result = await raceAfterHolder(
      db,
      { uid: s.roster[2].id, sql: "select public.respond_to_withdrawal_request($1, true) as outcome", params: [req] },
      { uid: s.roster[3].id, sql: "select public.respond_to_withdrawal_request($1, true) as outcome", params: [req] },
    );
    assert.equal(result.holder.outcome, "pending", "the third approval leaves one member to answer");
    assert.equal(result.racer.ok, true, "the fourth approval goes through after the third commits");
    if (result.racer.ok) assert.equal(result.racer.row.outcome, "completed");
    assert.equal(await entryStatus(c, s.reg), "withdrawn");
    assert.equal(await countEvents(c, s.reg, "withdrawn"), 1, "one withdrawal event, never two");
  });

  it("two leaders raising a request at the same time produce one open request", async () => {
    const db = "tech_gamer_r14_request_race";
    const c = await setup(db);
    const s = await registeredSquad(c, "rr");
    const result = await raceAfterHolder(
      db,
      { uid: s.leader.id, sql: "select public.request_squad_withdrawal($1) as id", params: [s.reg] },
      { uid: s.leader.id, sql: "select public.request_squad_withdrawal($1) as id", params: [s.reg] },
    );
    assert.equal(result.racer.ok, false, "the second request must not open a second request");
    if (!result.racer.ok) assert.match(result.racer.err.message, /WITHDRAWAL_REQUEST_PENDING/);
    const { rows } = await c.query("select count(*)::int as n from public.withdrawal_requests where registration_id = $1 and status = 'pending'", [s.reg]);
    assert.equal(rows[0].n, 1);
  });
});

describe("Round 14: expiry and deadline", () => {
  it("an expired request cannot be approved, and nothing is written", async () => {
    const c = await setup("tech_gamer_r14_expired");
    const s = await registeredSquad(c, "ex");
    const req = await raiseRequest(c, s.leader, s.reg);
    await ageRequest(c, req);
    await expectFail(asUser(c, s.roster[0].id, "select public.respond_to_withdrawal_request($1, true)", [req]), /WITHDRAWAL_REQUEST_EXPIRED/);
    await expectFail(asUser(c, s.roster[0].id, "select public.respond_to_withdrawal_request($1, false)", [req]), /WITHDRAWAL_REQUEST_EXPIRED/);
    const { rows } = await c.query("select count(*)::int as n from public.withdrawal_decisions where request_id = $1", [req]);
    assert.equal(rows[0].n, 0);
    assert.equal(await entryStatus(c, s.reg), "submitted");
  });

  it("the leader may raise a new request once the old one has expired, and the old one is closed", async () => {
    const c = await setup("tech_gamer_r14_reraise");
    const s = await registeredSquad(c, "rs");
    const old = await raiseRequest(c, s.leader, s.reg);
    await ageRequest(c, old);
    const fresh = await raiseRequest(c, s.leader, s.reg);
    assert.notEqual(fresh, old);
    assert.equal(await requestStatus(c, old), "expired");
    assert.equal(await requestStatus(c, fresh), "pending");
  });

  it("a request expires no later than the registration deadline", async () => {
    const c = await setup("tech_gamer_r14_expiry_cap");
    const s = await registeredSquad(c, "ec");
    const req = await raiseRequest(c, s.leader, s.reg);
    const { rows } = await c.query(
      "select (w.expires_at <= t.registration_deadline) as capped from public.withdrawal_requests w join public.tournaments t on t.id = w.tournament_id where w.id = $1",
      [req],
    );
    assert.equal(rows[0].capped, true);
  });

  it("an approval after the deadline is refused as closed, and nothing is written", async () => {
    const c = await setup("tech_gamer_r14_deadline");
    const s = await registeredSquad(c, "dl");
    const req = await raiseRequest(c, s.leader, s.reg);
    await c.query("update public.tournaments set registration_deadline = clock_timestamp() - interval '1 second' where id = $1", [s.tournament]);
    await expectFail(asUser(c, s.roster[0].id, "select public.respond_to_withdrawal_request($1, true)", [req]), /WITHDRAWAL_CLOSED/);
    assert.equal(await entryStatus(c, s.reg), "submitted");
  });
});

describe("Round 14: only registered members of this squad decide", () => {
  it("a non-member cannot approve, and sees no request", async () => {
    const c = await setup("tech_gamer_r14_outsider");
    const s = await registeredSquad(c, "no");
    const req = await raiseRequest(c, s.leader, s.reg);
    const outsider = await makePlayer(c, "outsider");
    await expectFail(asUser(c, outsider.id, "select public.respond_to_withdrawal_request($1, true)", [req]), /WITHDRAWAL_REQUEST_NOT_FOUND/);
    const { rows } = await asUser(c, outsider.id, "select public.list_my_withdrawal_requests() as list");
    assert.deepEqual(rows[0].list, []);
    assert.equal(await requestStatus(c, req), "pending");
  });

  it("a non-leader member cannot raise the request", async () => {
    const c = await setup("tech_gamer_r14_member_raise");
    const s = await registeredSquad(c, "mr");
    await expectFail(asUser(c, s.members[0].id, "select public.request_squad_withdrawal($1)", [s.reg]), /REGISTRATION_NOT_FOUND/);
  });

  it("the member list shows each decision by Player ID to members, and nothing to others", async () => {
    const c = await setup("tech_gamer_r14_list");
    const s = await registeredSquad(c, "ls");
    const req = await raiseRequest(c, s.leader, s.reg);
    await decide(c, s.roster[1], req, true);
    const { rows } = await asUser(c, s.roster[1].id, "select public.list_my_withdrawal_requests() as list");
    const entry = (rows[0].list as Array<{ request_id: string; decisions: Array<{ public_id: string; decision: string | null }>; can_respond: boolean }>)[0];
    assert.equal(entry.request_id, req);
    assert.equal(entry.decisions.length, 4);
    assert.equal(entry.decisions.find((d) => d.public_id === s.roster[1].publicId)?.decision, "approve");
    assert.equal(entry.can_respond, false, "this member has already answered");
  });
});

describe("Round 14: a leader cannot bypass the consent process", () => {
  it("withdraw_registration refuses a squad entry for the leader and changes nothing", async () => {
    const c = await setup("tech_gamer_r14_no_bypass_rpc");
    const s = await registeredSquad(c, "nb");
    await expectFail(asUser(c, s.leader.id, "select public.withdraw_registration($1)", [s.reg]), /SQUAD_WITHDRAWAL_REQUIRES_CONSENT/);
    assert.equal(await entryStatus(c, s.reg), "submitted");
  });

  it("the leader cannot write the entry, its request or its decisions directly", async () => {
    const c = await setup("tech_gamer_r14_no_bypass_tables");
    const s = await registeredSquad(c, "nt");
    const req = await raiseRequest(c, s.leader, s.reg);
    await expectFail(asUser(c, s.leader.id, "update public.registrations set status = 'withdrawn' where id = $1", [s.reg]), /permission denied/);
    await expectFail(asUser(c, s.leader.id, "update public.withdrawal_requests set status = 'completed', resolved_at = now() where id = $1", [req]), /permission denied/);
    await expectFail(
      asUser(c, s.leader.id, "insert into public.withdrawal_decisions (request_id, player_id, decision) values ($1, $2, 'approve')", [req, s.roster[1].id]),
      /permission denied/,
    );
    assert.equal(await entryStatus(c, s.reg), "submitted");
    assert.equal(await requestStatus(c, req), "pending");
  });

  it("the leader's own approval, however many times it is sent, never completes the withdrawal alone", async () => {
    const c = await setup("tech_gamer_r14_leader_alone");
    const s = await registeredSquad(c, "la");
    const req = await raiseRequest(c, s.leader, s.reg);
    assert.equal(await decide(c, s.leader, req, true), "pending");
    await expectFail(asUser(c, s.leader.id, "select public.respond_to_withdrawal_request($1, true)", [req]), /WITHDRAWAL_ALREADY_DECIDED/);
    assert.equal(await entryStatus(c, s.reg), "submitted");
  });

  it("the leader's withdrawal path cannot be reached for a solo entry through the squad request", async () => {
    const c = await setup("tech_gamer_r14_solo_request");
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "solo");
    const p = await makePlayer(c, "solo");
    const { rows } = await asUser(c, p.id, "select public.register_solo($1) as id", [t]);
    await expectFail(asUser(c, p.id, "select public.request_squad_withdrawal($1)", [rows[0].id]), /REGISTRATION_NOT_FOUND/);
  });
});

describe("Round 14: permanent withdrawal and no re-entry still hold", () => {
  it("after completion the entry cannot be requested again, re-entered, or un-withdrawn", async () => {
    const c = await setup("tech_gamer_r14_permanent");
    const s = await registeredSquad(c, "pm");
    const req = await raiseRequest(c, s.leader, s.reg);
    for (const m of s.roster) await decide(c, m, req, true);
    assert.equal(await entryStatus(c, s.reg), "withdrawn");

    await expectFail(asUser(c, s.leader.id, "select public.request_squad_withdrawal($1)", [s.reg]), /ALREADY_WITHDRAWN/);
    await expectFail(asUser(c, s.leader.id, "select public.withdraw_registration($1)", [s.reg]), /SQUAD_WITHDRAWAL_REQUIRES_CONSENT/);
    await expectFail(asUser(c, s.members[0].id, "select public.respond_to_withdrawal_request($1, true)", [req]), /WITHDRAWAL_REQUEST_CLOSED/);
    await expectFail(c.query("update public.registrations set status = 'submitted' where id = $1", [s.reg]), /WITHDRAWAL_IS_FINAL/);

    // A new squad with the same four players cannot enter the same tournament.
    const team2 = await makeSquad(c, s.leader, s.members, "Squad Again");
    await consentSquad(c, s.tournament, team2, s.roster);
    await expectFail(asUser(c, s.leader.id, "select public.register_squad($1, $2)", [s.tournament, team2]), /ALREADY_REGISTERED/);
  });

  it("a withdrawn entry shows as not withdrawable to the leader", async () => {
    const c = await setup("tech_gamer_r14_flag");
    const s = await registeredSquad(c, "fl");
    const req = await raiseRequest(c, s.leader, s.reg);
    for (const m of s.roster) await decide(c, m, req, true);
    const { rows } = await asUser(c, s.leader.id, "select (get_my_registrations()->0->>'can_withdraw')::boolean as w");
    assert.equal(rows[0].w, false);
  });

  it("the squad entry is not offered for direct withdrawal while open either", async () => {
    const c = await setup("tech_gamer_r14_open_flag");
    const s = await registeredSquad(c, "of");
    const { rows } = await asUser(c, s.leader.id, "select (get_my_registrations()->0->>'can_withdraw')::boolean as w");
    assert.equal(rows[0].w, false, "squad entries are withdrawn by consent, never by a direct button");
  });
});

describe("Round 14: requests and decisions are append-only and their identity is fixed", () => {
  it("a resolved request cannot change, and a pending request's identity cannot change", async () => {
    const c = await setup("tech_gamer_r14_guards");
    const s = await registeredSquad(c, "gd");
    const pending = await raiseRequest(c, s.leader, s.reg);
    await expectFail(c.query("update public.withdrawal_requests set requested_by = $2 where id = $1", [pending, s.members[0].id]), /WITHDRAWAL_REQUEST_IMMUTABLE/);
    await expectFail(c.query("update public.withdrawal_requests set status = 'pending', resolved_at = null where id = $1", [pending]), /WITHDRAWAL_REQUEST_FINAL/);
    for (const m of s.roster) await decide(c, m, pending, true);
    await expectFail(c.query("update public.withdrawal_requests set status = 'cancelled', resolved_at = now() where id = $1", [pending]), /WITHDRAWAL_REQUEST_FINAL/);
    await expectFail(c.query("delete from public.withdrawal_requests where id = $1", [pending]), /WITHDRAWAL_REQUESTS_ARE_PERMANENT/);
  });

  it("decisions cannot be edited or deleted, even by the table owner", async () => {
    const c = await setup("tech_gamer_r14_decisions_append");
    const s = await registeredSquad(c, "da");
    const req = await raiseRequest(c, s.leader, s.reg);
    await decide(c, s.roster[1], req, true);
    await expectFail(c.query("update public.withdrawal_decisions set decision = 'decline' where request_id = $1", [req]), /AUDIT_RECORDS_ARE_APPEND_ONLY/);
    await expectFail(c.query("delete from public.withdrawal_decisions where request_id = $1", [req]), /AUDIT_RECORDS_ARE_APPEND_ONLY/);
  });
});

describe("Round 14: rollback R_H", () => {
  it("refuses while any withdrawal request exists", async () => {
    const c = await setup("tech_gamer_r14_rbh_refuse");
    const s = await registeredSquad(c, "rf");
    await raiseRequest(c, s.leader, s.reg);
    await assert.rejects(c.query(rollback("R_H_20261221101206_squad_withdrawal_consent.sql")), /ROLLBACK_REFUSED_DATA_PRESENT/);
  });

  it("on an empty database it restores the 20261221101131 definitions of the two replaced functions", async () => {
    const pre = await freshDatabase({ database: "tech_gamer_r14_rbh_pre", stopBefore: "20261221101206" });
    const post = await freshDatabase({ database: "tech_gamer_r14_rbh_post", stopBefore: "20261221113523" });
    clients.push(pre, post);
    // Round 21 migrations sit on top of 101400 and roll back first, newest first.
    await post.query(rollback("R_J_20261221101233_player_lookup_limiter.sql"));
    await post.query(rollback("R_I_20261221101223_public_standings.sql"));
    await post.query(rollback("R_H_20261221101206_squad_withdrawal_consent.sql"));
    const def = async (c: pg.Client, sig: string) =>
      (await c.query("select md5(pg_get_functiondef($1::regprocedure)) as d", [sig])).rows[0].d;
    for (const sig of ["public.withdraw_registration(uuid)", "public.get_my_registrations()"]) {
      assert.equal(await def(post, sig), await def(pre, sig), `${sig} restored exactly`);
    }
    const gone = await post.query(
      "select count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('request_squad_withdrawal','respond_to_withdrawal_request','list_my_withdrawal_requests')",
    );
    assert.equal(gone.rows[0].n, 0);
    const tables = await post.query("select count(*)::int as n from pg_tables where schemaname = 'public' and tablename in ('withdrawal_requests','withdrawal_decisions')");
    assert.equal(tables.rows[0].n, 0);
  });
});

/** Table owner only: move a pending request's creation and expiry into the past (guards are re-enabled after). */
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
