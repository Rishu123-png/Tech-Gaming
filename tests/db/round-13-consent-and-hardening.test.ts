import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { freshDatabase, migrationsDir, publishTestLegalVersions } from "./harness";
import { backendPid, beginAs, openSession, waitUntilBlocked } from "./concurrency-helpers";
import { asUser, consentSquad, expectFail, inviteOk, inviteRefused, makePlayer, makeSquad, makeTournament, type Player, type Q } from "./milestone-4-helpers";

/**
 * Round 13: squad consent (M2), invitation cooldowns and caps (M1, L3), and the registration
 * hardening (L1 to L6). L7 (lock order) and L8 (team_id matching) are in round-13-races-and-identity.test.ts.
 * Local PostgreSQL only. Client calls run as the real `authenticated` role.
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

/** Owner-only: move a pending invitation's creation time back (the guard trigger is re-enabled after). */
async function ageInvitation(c: pg.Client, invitationId: string, interval: string): Promise<void> {
  await c.query("alter table public.squad_invitations disable trigger squad_invitations_guard");
  try {
    await c.query("update public.squad_invitations set created_at = now() - $2::interval where id = $1", [invitationId, interval]);
  } finally {
    await c.query("alter table public.squad_invitations enable trigger squad_invitations_guard");
  }
}

/** Builds a four-player squad (leader plus three members) and returns its ids. */
async function fourSquad(c: pg.Client, tag: string) {
  const leader = await makePlayer(c, `${tag}L`);
  const members = await Promise.all([1, 2, 3].map((i) => makePlayer(c, `${tag}${i}`)));
  const team = await makeSquad(c, leader, members, `Squad ${tag}`);
  return { leader, members, team, roster: [leader, ...members] as Player[] };
}

describe("Round 13 (M2): squad consent before registration", () => {
  it("registration is refused until every roster member has consented; the refusal names no member", async () => {
    const c = await setup("tech_gamer_r13_consent_all");
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "squad");
    const { leader, members, team } = await fourSquad(c, "cA");

    await expectFail(asUser(c, leader.id, "select public.register_squad($1, $2)", [t, team]), /ROSTER_CONSENT_REQUIRED/);

    await asUser(c, leader.id, "select public.grant_squad_registration_consent($1, $2)", [t, team]);
    await asUser(c, members[0].id, "select public.grant_squad_registration_consent($1, $2)", [t, team]);
    await expectFail(asUser(c, leader.id, "select public.register_squad($1, $2)", [t, team]), /ROSTER_CONSENT_REQUIRED/);

    await asUser(c, members[1].id, "select public.grant_squad_registration_consent($1, $2)", [t, team]);
    await asUser(c, members[2].id, "select public.grant_squad_registration_consent($1, $2)", [t, team]);
    await asUser(c, leader.id, "select public.register_squad($1, $2)", [t, team]);

    const n = await q("select count(*)::int as n from public.registration_members where tournament_id = $1", [t]);
    assert.equal(n.rows[0].n, 4, "all four members entered only after full consent");
  });

  it("consent is per tournament: consent for one tournament does not enter a squad into another", async () => {
    const c = await setup("tech_gamer_r13_consent_scope");
    const q: Q = (s, p) => c.query(s, p);
    const t1 = await makeTournament(q, "squad");
    const t2 = await makeTournament(q, "squad");
    const { leader, roster, team } = await fourSquad(c, "cS");
    await consentSquad(c, t1, team, roster);
    await asUser(c, leader.id, "select public.register_squad($1, $2)", [t1, team]);
    // Consent was not recorded for t2 yet; the squad's registration needs t2-specific consent.
    await expectFail(asUser(c, leader.id, "select public.register_squad($1, $2)", [t2, team]), /ROSTER_CONSENT_REQUIRED/);
  });

  it("only members consent; the window, format and draft status are enforced on consent too", async () => {
    const c = await setup("tech_gamer_r13_consent_guards");
    const q: Q = (s, p) => c.query(s, p);
    const squadT = await makeTournament(q, "squad");
    const soloT = await makeTournament(q, "solo");
    const draftT = await makeTournament(q, "squad", { status: "draft" });
    const closedT = await makeTournament(q, "squad", { deadlineOffset: "-1 day" });
    const { team, roster } = await fourSquad(c, "cG");
    const outsider = await makePlayer(c, "cGout");

    await expectFail(asUser(c, outsider.id, "select public.grant_squad_registration_consent($1, $2)", [squadT, team]), /TEAM_NOT_FOUND/);
    await expectFail(asUser(c, roster[0].id, "select public.grant_squad_registration_consent($1, $2)", [soloT, team]), /REGISTRATION_NOT_AVAILABLE/);
    await expectFail(asUser(c, roster[0].id, "select public.grant_squad_registration_consent($1, $2)", [draftT, team]), /REGISTRATION_NOT_AVAILABLE/);
    await expectFail(asUser(c, roster[0].id, "select public.grant_squad_registration_consent($1, $2)", [closedT, team]), /REGISTRATION_CLOSED/);
  });

  it("revoking consent blocks entry; a re-grant restores it; revoking after entry is refused", async () => {
    const c = await setup("tech_gamer_r13_consent_revoke");
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "squad");
    const { leader, members, team, roster } = await fourSquad(c, "cR");
    await consentSquad(c, t, team, roster);
    await asUser(c, members[0].id, "select public.revoke_squad_registration_consent($1, $2)", [t, team]);
    await expectFail(asUser(c, leader.id, "select public.register_squad($1, $2)", [t, team]), /ROSTER_CONSENT_REQUIRED/);

    await asUser(c, members[0].id, "select public.grant_squad_registration_consent($1, $2)", [t, team]);
    await asUser(c, leader.id, "select public.register_squad($1, $2)", [t, team]);

    await expectFail(asUser(c, members[1].id, "select public.revoke_squad_registration_consent($1, $2)", [t, team]), /ALREADY_REGISTERED/);
    await expectFail(asUser(c, members[1].id, "select public.grant_squad_registration_consent($1, $2)", [t, team]), /ALREADY_REGISTERED/);
  });

  it("consent status is visible to members only and carries no account identifiers", async () => {
    const c = await setup("tech_gamer_r13_consent_status");
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "squad");
    const { leader, members, team } = await fourSquad(c, "cT");
    const outsider = await makePlayer(c, "cTout");
    await asUser(c, members[0].id, "select public.grant_squad_registration_consent($1, $2)", [t, team]);

    const outside = await asUser(c, outsider.id, "select public.get_squad_consent_status($1, $2) as s", [t, team]);
    assert.equal(outside.rows[0].s, null, "non-members get no status");

    const { rows } = await asUser(c, leader.id, "select public.get_squad_consent_status($1, $2) as s", [t, team]);
    const s = rows[0].s as { is_leader: boolean; window_open: boolean; registered: boolean; members: Record<string, unknown>[] };
    assert.equal(s.is_leader, true);
    assert.equal(s.window_open, true);
    assert.equal(s.registered, false);
    assert.equal(s.members.length, 4);
    const consented = s.members.filter((m) => m.consented === true).length;
    assert.equal(consented, 1, "exactly the one member who consented");
    for (const m of s.members) {
      assert.deepEqual(Object.keys(m).sort(), ["consented", "free_fire_ign", "public_id", "role"]);
    }
  });

  it("members cannot write consent rows directly", async () => {
    const c = await setup("tech_gamer_r13_consent_direct");
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "squad");
    const { members, team } = await fourSquad(c, "cD");
    await expectFail(
      asUser(c, members[0].id, "insert into public.registration_consents (tournament_id, team_id, player_id) values ($1, $2, $3)", [t, team, members[0].id]),
      /permission denied/,
    );
    await expectFail(asUser(c, members[0].id, "select count(*) from public.registration_consents"), /permission denied/);
  });

  it("a revoke that races the leader's registration is refused once the entry has committed", async () => {
    const c = await setup("tech_gamer_r13_consent_race");
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "squad");
    const { leader, members, team, roster } = await fourSquad(c, "cX");
    await consentSquad(c, t, team, roster);

    const a = await openSession("tech_gamer_r13_consent_race");
    const b = await openSession("tech_gamer_r13_consent_race");
    clients.push(a, b);
    await beginAs(a, leader.id);
    await a.query("select public.register_squad($1, $2)", [t, team]); // holds tournament and team locks

    // The member's revoke waits on the tournament lock, the same order used by registration.
    const pending = (async (): Promise<Error | null> => {
      await beginAs(b, members[0].id);
      return b.query("select public.revoke_squad_registration_consent($1, $2)", [t, team]).then(
        () => null,
        (err: Error) => err,
      );
    })();
    await waitUntilBlocked(await backendPid(b));
    await a.query("commit");
    const err = await pending;
    await b.query(err ? "rollback" : "commit");
    assert.ok(err, "the revoke must not succeed after the entry exists");
    assert.match(err!.message, /ALREADY_REGISTERED/);
    const still = await q("select count(*)::int as n from public.registration_consents where team_id = $1 and revoked_at is null", [team]);
    assert.equal(still.rows[0].n, 4, "all four consents still stand");
  });
});

describe("Round 13 (M1, L3): invitation cooldown, per-player cap and stale declines", () => {
  it("a declined invitation cannot be re-sent to the same squad for seven days, then can", async () => {
    const c = await setup("tech_gamer_r13_cooldown");
    const leader = await makePlayer(c, "cdL");
    const target = await makePlayer(c, "cdT");
    const teamId = (await asUser(c, leader.id, "select public.create_squad($1) as id", ["Cooldown Squad"])).rows[0].id as string;
    const inv = (await inviteOk(c, leader.id, teamId, target.publicId)).rows[0].id as string;
    await asUser(c, target.id, "select public.respond_to_squad_invitation($1, false)", [inv]);

    await inviteRefused(c, leader.id, teamId, target.publicId, "PLAYER_UNAVAILABLE");

    await ageInvitation(c, inv, "8 days");
    await inviteOk(c, leader.id, teamId, target.publicId);
  });

  it("no player receives more than five invitations in seven days, across squads and statuses", async () => {
    const c = await setup("tech_gamer_r13_cap");
    const target = await makePlayer(c, "capT");
    for (let i = 0; i < 5; i++) {
      const leader = await makePlayer(c, `capL${i}`);
      const teamId = (await asUser(c, leader.id, "select public.create_squad($1) as id", [`Cap ${i}`])).rows[0].id as string;
      const inv = (await inviteOk(c, leader.id, teamId, target.publicId)).rows[0].id as string;
      await asUser(c, target.id, "select public.respond_to_squad_invitation($1, false)", [inv]);
    }
    const leader6 = await makePlayer(c, "capL6");
    const team6 = (await asUser(c, leader6.id, "select public.create_squad($1) as id", ["Cap six"])).rows[0].id as string;
    await inviteRefused(c, leader6.id, team6, target.publicId, "PLAYER_UNAVAILABLE");
  });

  it("a stale pending invitation can be declined, but cannot be accepted", async () => {
    const c = await setup("tech_gamer_r13_stale");
    const leader = await makePlayer(c, "stL");
    const target = await makePlayer(c, "stT");
    const teamId = (await asUser(c, leader.id, "select public.create_squad($1) as id", ["Stale Squad"])).rows[0].id as string;
    const inv = (await inviteOk(c, leader.id, teamId, target.publicId)).rows[0].id as string;
    await ageInvitation(c, inv, "8 days");
    await expectFail(asUser(c, target.id, "select public.respond_to_squad_invitation($1, true)", [inv]), /INVITATION_EXPIRED/);
    await asUser(c, target.id, "select public.respond_to_squad_invitation($1, false)", [inv]);
    const row = await c.query("select status from public.squad_invitations where id = $1", [inv]);
    assert.equal(row.rows[0].status, "declined");
  });
});

describe("Round 13 (L1, L4, L5, L6): registration hardening", () => {
  it("ROSTER_NOT_ELIGIBLE does not reveal a teammate's ineligibility reason", async () => {
    const c = await setup("tech_gamer_r13_roster");
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "squad");
    const { leader, members, team, roster } = await fourSquad(c, "rL");
    await consentSquad(c, t, team, roster);
    await c.query("update public.profiles set account_status = 'suspended' where id = $1", [members[0].id]);
    const err = await asUser(c, leader.id, "select public.register_squad($1, $2)", [t, team]).then(
      () => null,
      (e: Error & { detail?: string }) => e,
    );
    assert.ok(err, "an ineligible member must block registration");
    assert.equal(err!.message, "ROSTER_NOT_ELIGIBLE");
    assert.equal(err!.detail ?? null, null, "no teammate reason in the error detail");
  });

  it("withdrawal is refused in the database for a suspended account, and allowed again once reinstated", async () => {
    const c = await setup("tech_gamer_r13_suspend_withdraw");
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "solo");
    const p = await makePlayer(c, "swP");
    const reg = (await asUser(c, p.id, "select public.register_solo($1) as id", [t])).rows[0].id as string;
    await c.query("update public.profiles set account_status = 'suspended' where id = $1", [p.id]);
    await expectFail(asUser(c, p.id, "select public.withdraw_registration($1)", [reg]), /ACCOUNT_NOT_ACTIVE/);
    await c.query("update public.profiles set account_status = 'active' where id = $1", [p.id]);
    await asUser(c, p.id, "select public.withdraw_registration($1)", [reg]);
  });

  it("members can read squad identity but not the leader's account id", async () => {
    const c = await setup("tech_gamer_r13_teams_cols");
    const { members, team } = await fourSquad(c, "tc");
    const ok = await asUser(c, members[0].id, "select id, name, is_active from public.teams where id = $1", [team]);
    assert.equal(ok.rows[0].name, "Squad tc");
    await expectFail(asUser(c, members[0].id, "select leader_id from public.teams where id = $1", [team]), /permission denied/);
    await expectFail(asUser(c, members[0].id, "select * from public.teams where id = $1", [team]), /permission denied/);
  });

  it("the registration read returns tournament_id and team_id for both formats", async () => {
    const c = await setup("tech_gamer_r13_read_ids");
    const q: Q = (s, p) => c.query(s, p);
    const solo = await makeTournament(q, "solo");
    const squad = await makeTournament(q, "squad");
    const p = await makePlayer(c, "rdP");
    const soloReg = (await asUser(c, p.id, "select public.register_solo($1) as id", [solo])).rows[0].id as string;
    const { leader, roster, team } = await fourSquad(c, "rd");
    await consentSquad(c, squad, team, roster);
    await asUser(c, leader.id, "select public.register_squad($1, $2)", [squad, team]);

    const mine = (await asUser(c, p.id, "select public.get_my_registrations() as r")).rows[0].r as Record<string, unknown>[];
    const soloRow = mine.find((r) => r.id === soloReg)!;
    assert.equal(soloRow.tournament_id, solo);
    assert.equal(soloRow.team_id, null);
    const squadRows = (await asUser(c, leader.id, "select public.get_my_registrations() as r")).rows[0].r as Record<string, unknown>[];
    const squadRow = squadRows.find((r) => r.format === "squad")!;
    assert.equal(squadRow.tournament_id, squad);
    assert.equal(squadRow.team_id, team);
  });
});

describe("Round 13: rollback of the consent migration", () => {
  it("rollback G refuses while consent data exists", async () => {
    const c = await setup("tech_gamer_r13_rb_refuse");
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "squad");
    const { members, team } = await fourSquad(c, "rbR");
    await asUser(c, members[0].id, "select public.grant_squad_registration_consent($1, $2)", [t, team]);
    await assert.rejects(c.query(rollback("R_G_20261221101131_registration_consent_and_hardening.sql")), /ROLLBACK_REFUSED_DATA_PRESENT/);
  });

  it("rollback G on an empty consent table restores the 20261221101054 catalog, grants and function bodies", async () => {
    const pre = await freshDatabase({ database: "tech_gamer_r13_rb_pre", stopBefore: "20261221101131" });
    const post = await freshDatabase({ database: "tech_gamer_r13_rb_post", stopBefore: "20261221113523" });
    clients.push(pre, post);
    // Round 14 sits on top of 101300: its rollback runs first, as the chain requires.
    // Round 21 migrations sit on top of 101400 and roll back first, newest first.
    await post.query(rollback("R_J_20261221101233_player_lookup_limiter.sql"));
    await post.query(rollback("R_I_20261221101223_public_standings.sql"));
    await post.query(rollback("R_H_20261221101206_squad_withdrawal_consent.sql"));
    await post.query(rollback("R_G_20261221101131_registration_consent_and_hardening.sql"));
    const state = async (c: pg.Client) => {
      const fns = (await c.query(
        `select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as sig, md5(pg_get_functiondef(p.oid)) as def
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname not like 'guard_%' order by 1`,
      )).rows;
      const tables = (await c.query("select tablename from pg_tables where schemaname = 'public' order by 1")).rows.map((r) => r.tablename);
      const grants = (await c.query(
        `select has_table_privilege('authenticated', 'public.teams', 'select') as teams_select,
                has_table_privilege('anon', 'public.player_directory', 'select') as dir_anon,
                has_table_privilege('authenticated', 'public.player_directory', 'select') as dir_auth,
                has_table_privilege('anon', 'public.public_player_profiles', 'select') as view_anon`,
      )).rows[0];
      return { fns, tables, grants };
    };
    assert.deepEqual(await state(post), await state(pre));
  });
});

describe("Round 13: rollback of the read-identity migration", () => {
  it("rollback F restores the 20261221101031 get_my_registrations definition exactly", async () => {
    const pre = await freshDatabase({ database: "tech_gamer_r13_rbf_pre", stopBefore: "20261221101054" });
    const post = await freshDatabase({ database: "tech_gamer_r13_rbf_post", stopBefore: "20261221113523" });
    clients.push(pre, post);
    // Round 21 migrations sit on top of 101400 and roll back first, newest first.
    await post.query(rollback("R_J_20261221101233_player_lookup_limiter.sql"));
    await post.query(rollback("R_I_20261221101223_public_standings.sql"));
    await post.query(rollback("R_H_20261221101206_squad_withdrawal_consent.sql"));
    await post.query(rollback("R_G_20261221101131_registration_consent_and_hardening.sql"));
    await post.query(rollback("R_F_20261221101054_registration_read_identity.sql"));
    const def = async (c: pg.Client) =>
      (await c.query("select md5(pg_get_functiondef('public.get_my_registrations()'::regprocedure)) as d")).rows[0].d;
    assert.equal(await def(post), await def(pre));
  });
});

