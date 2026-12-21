import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { freshDatabase, migrationsDir, publishTestLegalVersions } from "./harness";
import { asUser, consentSquad, expectFail, inviteOk, inviteRefused, makePlayer, makeSquad, makeTournament, type Player, type Q } from "./milestone-4-helpers";

const clients: pg.Client[] = [];
after(async () => {
  for (const c of clients) await c.end().catch(() => {});
});

/**
 * Milestone 4 (Round 8 behaviour): Solo and Squad registration. Local PostgreSQL only (never a hosted project).
 * Client calls run as the real `authenticated` role with JWT claims, so RLS and grants are exercised.
 * Owner-only setup (suspending an account, moving a deadline) runs as the table owner.
 */

const rollbackDir = join(migrationsDir, "..", "rollbacks");
const rollback = (name: string) => readFileSync(join(rollbackDir, name), "utf8");

// ---------------------------------------------------------------------------
describe("Milestone 4 (R8): schema, RLS and grants", () => {
  it("new tables have RLS enabled and no client privileges; RPCs are granted to authenticated only", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_grants" });
    clients.push(c);
    for (const t of ["squad_invitations", "registration_members", "registration_events"]) {
      const { rows } = await c.query("select relrowsecurity from pg_class where oid = ('public.' || $1)::regclass", [t]);
      assert.equal(rows[0].relrowsecurity, true, `${t} RLS`);
      for (const role of ["anon", "authenticated"]) {
        const priv = await c.query("select has_table_privilege($1, ('public.' || $2)::regclass, 'SELECT') as p", [role, t]);
        assert.equal(priv.rows[0].p, false, `${role} must not read ${t}`);
      }
    }
    const rpcs = [
      "create_squad(text)", "invite_to_squad(uuid,text)", "respond_to_squad_invitation(uuid,boolean)",
      "list_my_squad_invitations()", "get_my_squads()", "register_solo(uuid)", "register_squad(uuid,uuid)",
      "withdraw_registration(uuid)", "get_my_registrations()",
    ];
    for (const sig of rpcs) {
      const a = await c.query("select has_function_privilege('authenticated', ('public.' || $1)::regprocedure, 'EXECUTE') as p", [sig]);
      const anon = await c.query("select has_function_privilege('anon', ('public.' || $1)::regprocedure, 'EXECUTE') as p", [sig]);
      assert.equal(a.rows[0].p, true, `authenticated executes ${sig}`);
      assert.equal(anon.rows[0].p, false, `anon must not execute ${sig}`);
    }
    const internal = await c.query(
      "select has_function_privilege('authenticated', 'public.registration_ineligibility(uuid)'::regprocedure, 'EXECUTE') as p",
    );
    assert.equal(internal.rows[0].p, false, "eligibility helper is internal");
  });

  it("every new SECURITY DEFINER function pins search_path to empty", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_search_path" });
    clients.push(c);
    const { rows } = await c.query<{ proname: string; proconfig: string[] | null }>(
      `select p.proname, p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prosecdef
          and p.proname in ('create_squad','invite_to_squad','respond_to_squad_invitation','list_my_squad_invitations',
                            'get_my_squads','register_solo','register_squad','withdraw_registration','get_my_registrations',
                            'request_squad_withdrawal','respond_to_withdrawal_request','list_my_withdrawal_requests')`,
    );
    // Round 14 adds three withdrawal RPCs to the nine Milestone 4 functions.
    assert.equal(rows.length, 12);
    for (const r of rows) assert.deepEqual(r.proconfig, ['search_path=""'], `${r.proname} search_path`);
  });

  it("clients cannot read roster snapshots, audit events or invitations directly", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_direct_reads" });
    clients.push(c);
    await publishTestLegalVersions((s, p) => c.query(s, p));
    const p = await makePlayer(c, "reader");
    await expectFail(asUser(c, p.id, "select * from public.registration_members"), /permission denied/);
    await expectFail(asUser(c, p.id, "select * from public.registration_events"), /permission denied/);
    await expectFail(asUser(c, p.id, "select * from public.squad_invitations"), /permission denied/);
  });
});

describe("Milestone 4 (R8): eligibility gates", () => {
  it("each unmet requirement blocks registration with its own code", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_elig" });
    clients.push(c);
    await publishTestLegalVersions((s, p) => c.query(s, p));
    const t = await makeTournament((s, p) => c.query(s, p), "solo");
    const noIgn = await makePlayer(c, "noign", { ign: null });
    await expectFail(asUser(c, noIgn.id, "select public.register_solo($1)", [t]), /IGN_REQUIRED/);
    const noUid = await makePlayer(c, "nouid", { uid: null });
    await expectFail(asUser(c, noUid.id, "select public.register_solo($1)", [t]), /UID_REQUIRED/);
    const noSocial = await makePlayer(c, "nosocial", { social: null });
    await expectFail(asUser(c, noSocial.id, "select public.register_solo($1)", [t]), /SOCIAL_HANDLE_REQUIRED/);
    const unverified = await makePlayer(c, "unverified", { verified: false });
    await expectFail(asUser(c, unverified.id, "select public.register_solo($1)", [t]), /EMAIL_NOT_VERIFIED/);
    const incomplete = await makePlayer(c, "incomplete", { complete: false });
    await expectFail(asUser(c, incomplete.id, "select public.register_solo($1)", [t]), /ONBOARDING_INCOMPLETE/);
  });

  it("a Kick handle alone satisfies the social requirement", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_kick" });
    clients.push(c);
    await publishTestLegalVersions((s, p) => c.query(s, p));
    const t = await makeTournament((s, p) => c.query(s, p), "solo");
    const kick = await makePlayer(c, "kicker", { social: "kick" });
    await asUser(c, kick.id, "select public.register_solo($1)", [t]);
  });
});

describe("Milestone 4 (R8): Solo registration", () => {
  it("registers once, records snapshots and an audit event, and blocks duplicates", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_solo" });
    clients.push(c);
    await publishTestLegalVersions((s, p) => c.query(s, p));
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "solo");
    const p = await makePlayer(c, "solo");
    await asUser(c, p.id, "select public.register_solo($1)", [t]);
    await expectFail(asUser(c, p.id, "select public.register_solo($1)", [t]), /ALREADY_REGISTERED/);
    const { rows } = await q("select count(*)::int as n from public.registration_events where event_type = 'registered'");
    assert.equal(rows[0].n, 1);
  });

  it("refuses unknown, draft, wrong-mode and closed tournaments", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_solo_refuse" });
    clients.push(c);
    await publishTestLegalVersions((s, p) => c.query(s, p));
    const q: Q = (s, p) => c.query(s, p);
    const p = await makePlayer(c, "refuse");
    const draft = await makeTournament(q, "solo", { status: "draft" });
    await expectFail(asUser(c, p.id, "select public.register_solo($1)", [draft]), /REGISTRATION_NOT_AVAILABLE/);
    const squad = await makeTournament(q, "squad");
    await expectFail(asUser(c, p.id, "select public.register_solo($1)", [squad]), /REGISTRATION_NOT_AVAILABLE/);
    const closed = await makeTournament(q, "solo", { deadlineOffset: "-1 hour" });
    await expectFail(asUser(c, p.id, "select public.register_solo($1)", [closed]), /REGISTRATION_CLOSED/);
  });
});

describe("Milestone 4 (R8): squads, invitations and squad registration", () => {
  it("creates squads, rejects duplicate names, and refuses ineligible leaders", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_squad" });
    clients.push(c);
    await publishTestLegalVersions((s, p) => c.query(s, p));
    const leader = await makePlayer(c, "lead");
    await asUser(c, leader.id, "select public.create_squad($1)", ["Alpha One"]);
    await expectFail(asUser(c, leader.id, "select public.create_squad($1)", ["alpha one"]), /SQUAD_NAME_TAKEN/);
    const noIgn = await makePlayer(c, "lead2", { ign: null });
    await expectFail(asUser(c, noIgn.id, "select public.create_squad($1)", ["Beta"]), /IGN_REQUIRED/);
  });

  it("invitations: a leader only, and an unknown Player ID is refused", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_invite" });
    clients.push(c);
    await publishTestLegalVersions((s, p) => c.query(s, p));
    const leader = await makePlayer(c, "ldr");
    const other = await makePlayer(c, "oth");
    const { rows } = await asUser(c, leader.id, "select public.create_squad($1) as id", ["Gamma"]);
    const teamId = rows[0].id as string;
    await inviteRefused(c, other.id, teamId, leader.publicId, "TEAM_NOT_FOUND");
    await inviteRefused(c, leader.id, teamId, "TG-000000", "PLAYER_UNAVAILABLE");
  });

  it("a squad holds at most four players: the fourth seat is enforced at acceptance", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_cap" });
    clients.push(c);
    await publishTestLegalVersions((s, p) => c.query(s, p));
    const leader = await makePlayer(c, "cap0");
    const others: Player[] = [];
    for (let i = 1; i <= 4; i++) others.push(await makePlayer(c, `cap${i}`));
    const teamId = await makeSquad(c, leader, others.slice(0, 2), "Full Squad");
    // Leader + 2 members = 3 seats. Two invitations may both be pending; only one can be accepted.
    const { rows: i3 } = await inviteOk(c, leader.id, teamId, others[2].publicId);
    const { rows: i4 } = await inviteOk(c, leader.id, teamId, others[3].publicId);
    await asUser(c, others[2].id, "select public.respond_to_squad_invitation($1, true)", [i3[0].id]);
    await expectFail(asUser(c, others[3].id, "select public.respond_to_squad_invitation($1, true)", [i4[0].id]), /SQUAD_FULL/);
  });
});

describe("Milestone 4 (R8): squad registration and multi-squad rules", () => {
  it("requires exactly four eligible players and registers the whole roster", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_squadreg" });
    clients.push(c);
    await publishTestLegalVersions((s, p) => c.query(s, p));
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "squad");
    const leader = await makePlayer(c, "sq0");
    const others = [1, 2, 3].map((i) => makePlayer(c, `sq${i}`));
    const members = await Promise.all(others);
    const team = await makeSquad(c, leader, members, "Roster Squad");
    await consentSquad(c, t, team, [leader, ...members]);
    await asUser(c, leader.id, "select public.register_squad($1, $2)", [t, team]);
    const { rows } = await q("select count(*)::int as n from public.registration_members");
    assert.equal(rows[0].n, 4);
  });

  it("a player entered through one squad cannot be entered through another squad in the same tournament", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_multi" });
    clients.push(c);
    await publishTestLegalVersions((s, p) => c.query(s, p));
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "squad");
    const shared = await makePlayer(c, "shared");
    const l1 = await makePlayer(c, "l1");
    const l2 = await makePlayer(c, "l2");
    const a = await Promise.all([1, 2].map((i) => makePlayer(c, `a${i}`)));
    const b = await Promise.all([1, 2].map((i) => makePlayer(c, `b${i}`)));
    const teamA = await makeSquad(c, l1, [a[0], a[1], shared], "Squad A");
    const teamB = await makeSquad(c, l2, [b[0], b[1], shared], "Squad B");
    await consentSquad(c, t, teamA, [l1, a[0], a[1], shared]);
    await consentSquad(c, t, teamB, [l2, b[0], b[1], shared]);
    await asUser(c, l1.id, "select public.register_squad($1, $2)", [t, teamA]);
    await expectFail(asUser(c, l2.id, "select public.register_squad($1, $2)", [t, teamB]), /ALREADY_REGISTERED/);
  });

  it("only the squad leader may register the squad", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_leaderreg" });
    clients.push(c);
    await publishTestLegalVersions((s, p) => c.query(s, p));
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "squad");
    const leader = await makePlayer(c, "lr0");
    const members = await Promise.all([1, 2, 3].map((i) => makePlayer(c, `lr${i}`)));
    const team = await makeSquad(c, leader, members, "Leader Only");
    await expectFail(asUser(c, members[0].id, "select public.register_squad($1, $2)", [t, team]), /TEAM_NOT_FOUND/);
  });
});

describe("Milestone 4 (R8): withdrawal, finality and the deadline", () => {
  it("withdraw by the solo player; the entry stays final and cannot be re-entered", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_withdraw" });
    clients.push(c);
    await publishTestLegalVersions((s, p) => c.query(s, p));
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "solo");
    const p = await makePlayer(c, "wd");
    const { rows } = await asUser(c, p.id, "select public.register_solo($1) as id", [t]);
    const regId = rows[0].id as string;
    const other = await makePlayer(c, "wdother");
    await expectFail(asUser(c, other.id, "select public.withdraw_registration($1)", [regId]), /REGISTRATION_NOT_FOUND/);
    await asUser(c, p.id, "select public.withdraw_registration($1)", [regId]);
    await expectFail(asUser(c, p.id, "select public.withdraw_registration($1)", [regId]), /ALREADY_WITHDRAWN/);
    await expectFail(asUser(c, p.id, "select public.register_solo($1)", [t]), /ALREADY_REGISTERED/);
    await expectFail(q("update public.registrations set status = 'submitted' where id = $1", [regId]), /WITHDRAWAL_IS_FINAL/);
  });

  it("withdrawal is refused after the deadline on the database clock", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_deadline" });
    clients.push(c);
    await publishTestLegalVersions((s, p) => c.query(s, p));
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "solo");
    const p = await makePlayer(c, "dl");
    const { rows } = await asUser(c, p.id, "select public.register_solo($1) as id", [t]);
    await q("update public.tournaments set registration_deadline = now() - interval '1 second' where id = $1", [t]);
    await expectFail(asUser(c, p.id, "select public.withdraw_registration($1)", [rows[0].id]), /WITHDRAWAL_CLOSED/);
  });
});

describe("Milestone 4 (R8): audit immutability and the read model", () => {
  it("audit events and roster snapshots are append-only for every role, including the owner", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_audit" });
    clients.push(c);
    await publishTestLegalVersions((s, p) => c.query(s, p));
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "solo");
    const p = await makePlayer(c, "aud");
    await asUser(c, p.id, "select public.register_solo($1)", [t]);
    await expectFail(q("update public.registration_events set event_type = 'withdrawn'"), /AUDIT_RECORDS_ARE_APPEND_ONLY/);
    await expectFail(q("delete from public.registration_events"), /AUDIT_RECORDS_ARE_APPEND_ONLY/);
    await expectFail(q("truncate public.registration_events"), /AUDIT_RECORDS_ARE_APPEND_ONLY/);
    await expectFail(q("update public.registration_members set ign_snapshot = 'x'"), /AUDIT_RECORDS_ARE_APPEND_ONLY/);
    await expectFail(q("delete from public.registration_members"), /AUDIT_RECORDS_ARE_APPEND_ONLY/);
    await expectFail(q("truncate public.registration_members"), /AUDIT_RECORDS_ARE_APPEND_ONLY/);
  });

  it("the player's entries show roster Player IDs and IGNs, never UIDs", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_readmodel" });
    clients.push(c);
    await publishTestLegalVersions((s, p) => c.query(s, p));
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "solo");
    const p = await makePlayer(c, "rm", { uid: "987654321" });
    await asUser(c, p.id, "select public.register_solo($1)", [t]);
    const { rows } = await asUser(c, p.id, "select public.get_my_registrations() as j");
    assert.doesNotMatch(JSON.stringify(rows[0].j), /987654321/);
    assert.match(JSON.stringify(rows[0].j), /IGN_rm/);
  });
});

describe("Milestone 4 (R8): migration ordering and rollback safety", () => {
  it("rollback E then D on an empty Milestone 4 schema restores the pre-Milestone 4 catalog", async () => {
    const pre = await freshDatabase({ database: "tech_gamer_m4_rb_pre", stopBefore: "20261221101031" });
    const post = await freshDatabase({ database: "tech_gamer_m4_rb_post", stopBefore: "20261221113523" });
    clients.push(pre, post);
    // Round 21 migrations sit on top of 101400 and roll back first, newest first.
    await post.query(rollback("R_J_20261221101233_player_lookup_limiter.sql"));
    await post.query(rollback("R_I_20261221101223_public_standings.sql"));
    await post.query(rollback("R_H_20261221101206_squad_withdrawal_consent.sql"));
    await post.query(rollback("R_G_20261221101131_registration_consent_and_hardening.sql"));
    await post.query(rollback("R_F_20261221101054_registration_read_identity.sql"));
    await post.query(rollback("R_E_20261221101045_registration_lifecycle.sql"));
    await post.query(rollback("R_D_20261221101031_milestone_4_registration.sql"));
    const objs = async (c: pg.Client) =>
      (await c.query(
        `select 'fn:' || p.proname as o from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname not like 'guard_%'
         union all select 'tbl:' || tablename from pg_tables where schemaname = 'public'
         union all select 'col:' || column_name from information_schema.columns where table_schema = 'public' and table_name = 'tournaments'`,
      )).rows.map((r) => r.o as string).sort();
    assert.deepEqual(await objs(post), await objs(pre));
  });

  it("rollback E and rollback D both refuse on data, and the lifecycle guards survive the refusal", async () => {
    const c = await freshDatabase({ database: "tech_gamer_m4_rb_refuse" });
    clients.push(c);
    await publishTestLegalVersions((s, p) => c.query(s, p));
    const q: Q = (s, p) => c.query(s, p);
    const t = await makeTournament(q, "solo");
    const p = await makePlayer(c, "rbr");
    await asUser(c, p.id, "select public.register_solo($1)", [t]);

    await expectFail(c.query(rollback("R_E_20261221101045_registration_lifecycle.sql")), /ROLLBACK_REFUSED_DATA_PRESENT/);
    await c.query("rollback");
    const guards = await q(
      `select count(*)::int as n from pg_trigger
        where not tgisinternal and tgname in ('registrations_guard_lifecycle','registrations_no_truncate',
          'registration_events_append_only','registration_events_no_truncate','registration_members_append_only',
          'registration_members_no_truncate','squad_invitations_guard')`,
    );
    assert.equal(guards.rows[0].n, 7, "all seven lifecycle triggers still exist");
    await expectFail(q("delete from public.registrations"), /REGISTRATION_RECORDS_ARE_PERMANENT/);

    await expectFail(c.query(rollback("R_D_20261221101031_milestone_4_registration.sql")), /ROLLBACK_REFUSED_DATA_PRESENT/);
    await c.query("rollback");
    const still = await q("select count(*)::int as n from public.registration_members");
    assert.equal(still.rows[0].n, 1, "no data was removed");
  });
});
