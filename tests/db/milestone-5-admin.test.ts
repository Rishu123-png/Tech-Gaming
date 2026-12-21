import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import { asRole, freshDatabase, publishTestLegalVersions } from "./harness";
import { asUser, expectFail, makePlayer, type Player, type Q } from "./milestone-4-helpers";

/**
 * Milestone 5: admin dashboard database contract. Local PostgreSQL only.
 * Every admin RPC and table is exercised as the real `anon` / `authenticated` roles with JWT claims, so RLS,
 * grants and the is_admin() checks inside the functions are what decide each result.
 */

const LIST_SIG = "public.list_admin_registrations(uuid,text,text,text,integer,integer)";

// md5(pg_get_functiondef / pg_get_triggerdef) of each object on staging (emmtcryfxdoqrtdksmwy), read-only.
// These objects are now created by the migrations in supabase/migrations/ (2026122111392x, 20261221121120).
const STAGING_FINGERPRINTS = {
  get_admin_dashboard_overview: "72af83ba90f05a4cc5a1b91527f0c4f8",
  // Phase 3 deliberately changed this function (organiser-owned tournament writes are audited with actor_role).
  // The Milestone 5 staging value was d3826e64995661d05a01a9c2058b9b98. Staging has NOT received Phase 3 yet.
  audit_admin_tournament_change: "8f98f4d52bf0b115d6868ec35d86e1ab",
  trigger: "1f6107ca73468f7ed759bf889c896e20",
  list_admin_registrations: "63539103ca0ab5f88974f2df6039af6a",
  record_admin_audit_event: "5582b6eef700b76e3b7e038b610a9d10",
  current_user_is_active_admin: "f33b4e768b1b3502ad8b83cc343d2052",
} as const;

let c: pg.Client;
let q: Q;
let admin: Player;
let adminOrgId: string;
let p1: Player;
let p2: Player;
let tournamentSolo: string;
let regP1: string;
let regP2: string;

const clients: pg.Client[] = [];
after(async () => {
  for (const cl of clients) await cl.end().catch(() => {});
});

/** The Master Admin is designated only through the owner-only function (Phase 3). There is exactly one. */
async function designateAdmin(id: string) {
  await q("select public.designate_master_admin($1)", [id]);
}

before(async () => {
  c = await freshDatabase({ database: "tech_gamer_m5", keepAuditTrigger: true });
  clients.push(c);
  q = (sql, params) => c.query(sql, params);
  await publishTestLegalVersions(q);

  admin = await makePlayer(c, "admin");
  await designateAdmin(admin.id);
  adminOrgId = (await c.query("select id from public.organisers where profile_id = $1", [admin.id])).rows[0].id as string;
  p1 = await makePlayer(c, "p1", { ign: "NovaShade", uid: "10000000001" });
  p2 = await makePlayer(c, "p2", { ign: "Krypt0n", uid: "10000000002" });

  // Created as the admin, so the audit trigger runs with a real admin session (and persists its audit row).
  tournamentSolo = (
    await asUser(
      c,
      admin.id,
      `insert into public.tournaments (slug, title, format, status, game, entry_fee_type, starts_at, registration_deadline, organiser_id)
       values ('m5-solo-cup', 'M5 Solo Cup', 'solo', 'upcoming', 'free_fire', 'free', now() + interval '10 days', now() + interval '5 days', public.current_organiser_id())
       returning id`,
    )
  ).rows[0].id as string;
  regP1 = (await asUser(c, p1.id, "select public.register_solo($1) as id", [tournamentSolo])).rows[0].id as string;
  regP2 = (await asUser(c, p2.id, "select public.register_solo($1) as id", [tournamentSolo])).rows[0].id as string;
  await asUser(c, p2.id, "select public.withdraw_registration($1)", [regP2]);
});

// ---------------------------------------------------------------------------
describe("Milestone 5: privileges and table grants", () => {
  it("the repo-built admin objects match their staging fingerprints (md5 of the catalog definition)", async () => {
    const { rows } = await c.query(`
      select 'get_admin_dashboard_overview' as obj, md5(pg_get_functiondef('public.get_admin_dashboard_overview()'::regprocedure)) as md5
      union all select 'audit_admin_tournament_change', md5(pg_get_functiondef('public.audit_admin_tournament_change()'::regprocedure))
      union all select 'trigger', md5(pg_get_triggerdef(t.oid)) from pg_trigger t where tgname = 'audit_admin_tournament_change'
      union all select 'list_admin_registrations', md5(pg_get_functiondef('${LIST_SIG}'::regprocedure))
      union all select 'record_admin_audit_event', md5(pg_get_functiondef('public.record_admin_audit_event(text,text,text,jsonb)'::regprocedure))
      union all select 'current_user_is_active_admin', md5(pg_get_functiondef('public.current_user_is_active_admin()'::regprocedure))`);
    const got = Object.fromEntries(rows.map((r) => [r.obj, r.md5]));
    assert.deepEqual(got, STAGING_FINGERPRINTS);
  });

  it("the audit trigger function is not executable by anon, authenticated or PUBLIC", async () => {
    const { rows } = await c.query(
      `select has_function_privilege('anon', 'public.audit_admin_tournament_change()', 'EXECUTE') as anon,
              has_function_privilege('authenticated', 'public.audit_admin_tournament_change()', 'EXECUTE') as auth,
              has_function_privilege('public', 'public.audit_admin_tournament_change()', 'EXECUTE') as pub`,
    );
    assert.deepEqual(rows[0], { anon: false, auth: false, pub: false });
  });

  it("anonymous users cannot execute any admin RPC", async () => {
    const { rows } = await c.query(
      `select has_function_privilege('anon', 'public.list_admin_registrations(uuid,text,text,text,integer,integer)', 'EXECUTE') as list,
              has_function_privilege('anon', 'public.get_admin_dashboard_overview()', 'EXECUTE') as overview,
              has_function_privilege('anon', 'public.record_admin_audit_event(text,text,text,jsonb)', 'EXECUTE') as audit`,
    );
    assert.deepEqual(rows[0], { list: false, overview: false, audit: false });
  });

  it("authenticated can execute the admin RPCs (the function checks is_admin() itself)", async () => {
    const { rows } = await c.query(
      `select has_function_privilege('authenticated', 'public.list_admin_registrations(uuid,text,text,text,integer,integer)', 'EXECUTE') as list,
              has_function_privilege('authenticated', 'public.get_admin_dashboard_overview()', 'EXECUTE') as overview`,
    );
    assert.deepEqual(rows[0], { list: true, overview: true });
  });

  it("admin_audit_logs has RLS enabled and forced, and clients cannot write to it", async () => {
    const { rows } = await c.query(`
      select relrowsecurity, relforcerowsecurity,
        has_table_privilege('authenticated', 'public.admin_audit_logs', 'INSERT') as ins,
        has_table_privilege('authenticated', 'public.admin_audit_logs', 'UPDATE') as upd,
        has_table_privilege('authenticated', 'public.admin_audit_logs', 'DELETE') as del,
        has_table_privilege('anon', 'public.admin_audit_logs', 'SELECT') as anon_sel
      from pg_class where oid = 'public.admin_audit_logs'::regclass`);
    assert.deepEqual(rows[0], { relrowsecurity: true, relforcerowsecurity: true, ins: false, upd: false, del: false, anon_sel: false });
  });

  it("clients cannot delete, truncate or reference tournaments; they can insert and update (admin policies still apply)", async () => {
    const { rows } = await c.query(`
      select has_table_privilege('authenticated', 'public.tournaments', 'DELETE') as del,
             has_table_privilege('authenticated', 'public.tournaments', 'TRUNCATE') as tru,
             has_table_privilege('authenticated', 'public.tournaments', 'REFERENCES') as ref,
             has_table_privilege('authenticated', 'public.tournaments', 'INSERT') as ins,
             has_table_privilege('authenticated', 'public.tournaments', 'UPDATE') as upd`);
    assert.deepEqual(rows[0], { del: false, tru: false, ref: false, ins: true, upd: true });
  });

  it("the RPC return type carries no e-mail address or date of birth", async () => {
    const { rows } = await c.query(`select pg_get_function_result('${LIST_SIG}'::regprocedure) as cols`);
    const cols = rows[0].cols as string;
    assert.doesNotMatch(cols, /email/i);
    assert.doesNotMatch(cols, /birth|dob/i);
    assert.match(cols, /free_fire_uid/);
    assert.match(cols, /team_name_snapshot/);
  });
});

// ---------------------------------------------------------------------------
describe("Milestone 5: who can call the admin RPCs", () => {
  it("an active admin gets the overview counts from the database", async () => {
    const totals = await c.query(`select count(*)::int as n, count(*) filter (where account_status='suspended')::int as s from public.profiles`);
    const { rows } = await asRole(c, { role: "authenticated", uid: admin.id }, (qq) =>
      qq("select public.get_admin_dashboard_overview() as o"),
    );
    const o = rows[0].o as Record<string, Record<string, number>>;
    assert.equal(o.players.total, totals.rows[0].n);
    assert.equal(o.players.suspended, totals.rows[0].s);
    assert.equal(o.tournaments.upcoming, 1);
    assert.equal(o.registrations.total, 2);
    assert.equal(o.registrations.withdrawn, 1);
    assert.equal(o.registrations.solo, 2);
    assert.equal(o.registrations.squad, 0);
  });

  it("a player is refused the overview and the registration list", async () => {
    await expectFail(
      asRole(c, { role: "authenticated", uid: p1.id }, (qq) => qq("select public.get_admin_dashboard_overview()")),
      /ADMIN_REQUIRED/,
    );
    await expectFail(
      asRole(c, { role: "authenticated", uid: p1.id }, (qq) => qq(`select * from public.list_admin_registrations()`)),
      /ADMIN_REQUIRED/,
    );
  });

  it("an anonymous caller cannot execute the admin RPCs at all", async () => {
    await expectFail(asRole(c, { role: "anon" }, (qq) => qq("select public.get_admin_dashboard_overview()")), /permission denied/);
    await expectFail(asRole(c, { role: "anon" }, (qq) => qq(`select * from public.list_admin_registrations()`)), /permission denied/);
  });

  it("a suspended administrator is refused, because is_admin() requires an active account", async () => {
    // There is only one Master Admin (exclusivity), so the suspension is applied to that row and restored after.
    await c.query("update public.profiles set account_status = 'suspended' where id = $1", [admin.id]);
    try {
      await expectFail(
        asRole(c, { role: "authenticated", uid: admin.id }, (qq) => qq("select public.get_admin_dashboard_overview()")),
        /ADMIN_REQUIRED/,
      );
      await expectFail(
        asRole(c, { role: "authenticated", uid: admin.id }, (qq) => qq(`select * from public.list_admin_registrations()`)),
        /ADMIN_REQUIRED/,
      );
    } finally {
      await c.query("update public.profiles set account_status = 'active' where id = $1", [admin.id]);
    }
  });

  it("profile reads: a player sees only their own row, and an admin can read a player's row (detail page join)", async () => {
    const other = await makePlayer(c, "p-other-profile");
    const ownRows = await asRole(c, { role: "authenticated", uid: p1.id }, (qq) =>
      qq("select id from public.profiles where id = any($1::uuid[])", [[p1.id, other.id]]),
    );
    assert.deepEqual(ownRows.rows.map((r) => r.id), [p1.id]);
    const adminRows = await asRole(c, { role: "authenticated", uid: admin.id }, (qq) =>
      qq("select id from public.profiles where id = any($1::uuid[])", [[p1.id, other.id]]),
    );
    assert.equal(adminRows.rows.length, 2);
  });

  it("an admin cannot write an audit entry with an action the app does not record", async () => {
    await expectFail(
      asRole(c, { role: "authenticated", uid: admin.id }, (qq) =>
        qq("select public.record_admin_audit_event('fake.action', 'tournament', null, '{}'::jsonb)"),
      ),
      /INVALID_AUDIT_ACTION/,
    );
  });

  it("a player cannot write an audit entry through the audit RPC", async () => {
    await expectFail(
      asRole(c, { role: "authenticated", uid: p1.id }, (qq) =>
        qq("select public.record_admin_audit_event('fake.action', 'tournament', null, '{}'::jsonb)"),
      ),
      /ADMIN_REQUIRED/,
    );
  });

  it("a player sees no audit rows (RLS), while an admin sees all of them", async () => {
    const total = (await c.query("select count(*)::int as n from public.admin_audit_logs")).rows[0].n as number;
    assert.equal(total >= 1, true, "setup created at least one audit row");
    const asPlayer = await asRole(c, { role: "authenticated", uid: p1.id }, (qq) => qq("select count(*)::int as n from public.admin_audit_logs"));
    assert.equal(asPlayer.rows[0].n, 0);
    const asAdmin = await asRole(c, { role: "authenticated", uid: admin.id }, (qq) => qq("select count(*)::int as n from public.admin_audit_logs"));
    assert.equal(asAdmin.rows[0].n, total);
  });

  it("a player sees only their own registrations in the base table (RLS), an admin sees every registration", async () => {
    const asPlayer = await asRole(c, { role: "authenticated", uid: p1.id }, (qq) => qq("select id from public.registrations"));
    assert.equal(asPlayer.rows.every((r) => r.id === regP1), true);
    const asAdmin = await asRole(c, { role: "authenticated", uid: admin.id }, (qq) => qq("select id from public.registrations"));
    const ids = asAdmin.rows.map((r) => r.id).sort();
    assert.deepEqual(ids, [regP1, regP2].sort());
  });
});

// ---------------------------------------------------------------------------
describe("Milestone 5: registration search RPC behaviour (as an active admin)", () => {
  const admRows = (args: string, params: unknown[] = []) =>
    asRole(c, { role: "authenticated", uid: admin.id }, (qq) => qq(`select * from public.list_admin_registrations(${args})`, params)).then((r) => r.rows);

  it("returns every registration, newest first", async () => {
    const rows = await admRows("");
    assert.equal(rows.length, 2);
    const t = rows.map((r) => new Date(r.registered_at).getTime());
    assert.equal(t[0] >= t[1], true);
  });

  it("filters by tournament, format and status (withdrawn)", async () => {
    assert.equal((await admRows("p_tournament_id => $1::uuid", [tournamentSolo])).length, 2);
    assert.equal((await admRows("p_tournament_id => $1::uuid", ["00000000-0000-4000-8000-000000000000"])).length, 0);
    assert.equal((await admRows("p_format => 'squad'")).length, 0);
    assert.equal((await admRows("p_format => 'solo'")).length, 2);
    const withdrawn = await admRows("p_status => 'withdrawn'");
    assert.deepEqual(withdrawn.map((r) => r.registration_id), [regP2]);
  });

  it("searches player name, public player ID, Free Fire IGN, UID and squad name", async () => {
    const byIgn = await admRows("p_search => $1", ["novashade"]);
    assert.deepEqual(byIgn.map((r) => r.registration_id), [regP1]);
    const byUid = await admRows("p_search => $1", ["10000000002"]);
    assert.deepEqual(byUid.map((r) => r.registration_id), [regP2]);
    const pub = (await c.query("select public_id from public.profiles where id = $1", [p1.id])).rows[0].public_id as string;
    const byPublic = await admRows("p_search => $1", [pub]);
    assert.deepEqual(byPublic.map((r) => r.registration_id), [regP1]);
    const byName = await admRows("p_search => $1", [`Player p1`]);
    assert.deepEqual(byName.map((r) => r.registration_id), [regP1]);
    assert.equal((await admRows("p_search => $1", ["no-such-thing-xyz"])).length, 0);
  });

  it("paginates with limit and offset, and refuses limits above 100", async () => {
    const first = await admRows("p_limit => 1, p_offset => 0");
    const second = await admRows("p_limit => 1, p_offset => 1");
    assert.equal(first.length, 1);
    assert.equal(second.length, 1);
    assert.notEqual(first[0].registration_id, second[0].registration_id);
    await expectFail(admRows("p_limit => 101"), /INVALID_LIMIT/);
    await expectFail(admRows("p_limit => 0"), /INVALID_LIMIT/);
    await expectFail(admRows("p_offset => -1"), /INVALID_OFFSET/);
  });

  it("refuses unknown format and status values", async () => {
    await expectFail(admRows("p_format => 'league'"), /INVALID_FORMAT/);
    await expectFail(admRows("p_status => 'submitted'"), /INVALID_STATUS/);
  });

  it("KNOWN MISMATCH: the RPC rejects the real statuses submitted/confirmed/rejected, and 'registered' matches nothing", async () => {
    // Recorded so that a database change to the status allow-list is noticed and the UI can be updated.
    await expectFail(admRows("p_status => 'confirmed'"), /INVALID_STATUS/);
    assert.equal((await admRows("p_status => 'registered'")).length, 0);
  });
});

// ---------------------------------------------------------------------------
describe("Milestone 5: tournament writes and the audit trail", () => {
  it("an admin creates a tournament and the trigger writes the audit entry (no frontend audit write)", async () => {
    const rows = await asRole(c, { role: "authenticated", uid: admin.id }, async (qq) => {
      const ins = await qq(
        `insert into public.tournaments (slug, title, format, status, game, entry_fee_type, starts_at, organiser_id)
         values ('m5-created-cup', 'M5 Created Cup', 'solo', 'draft', 'free_fire', 'free', now() + interval '10 days', public.current_organiser_id()) returning id`,
      );
      const audit = await qq(
        `select action, target_type, details from public.admin_audit_logs
         where target_id = $1 and action = 'tournament.created'`,
        [ins.rows[0].id],
      );
      return audit.rows;
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].target_type, "tournament");
    assert.equal(rows[0].details.slug, "m5-created-cup");
  });

  it("an admin updates a tournament and the audit entry lists the changed fields", async () => {
    const rows = await asRole(c, { role: "authenticated", uid: admin.id }, async (qq) => {
      const upd = await qq(`update public.tournaments set title = 'M5 Renamed Cup' where id = $1 returning id`, [tournamentSolo]);
      assert.equal(upd.rowCount, 1);
      const audit = await qq(
        `select details from public.admin_audit_logs where target_id = $1 and action = 'tournament.updated' order by created_at desc limit 1`,
        [tournamentSolo],
      );
      return audit.rows;
    });
    assert.equal(rows.length, 1);
    assert.ok((rows[0].details.changed_fields as string[]).includes("title"));
    assert.equal(rows[0].details.changed_fields.length >= 1, true);
  });

  it("a player cannot insert a tournament (refused) or update one (no rows change)", async () => {
    await expectFail(
      asRole(c, { role: "authenticated", uid: p1.id }, (qq) =>
        qq(`insert into public.tournaments (slug, title, format, status, organiser_id) values ('p1-hack', 'Player Hack', 'solo', 'draft', $1)`, [adminOrgId]),
      ),
      /row-level security|permission denied/,
    );
    const upd = await asRole(c, { role: "authenticated", uid: p1.id }, (qq) =>
      qq(`update public.tournaments set title = 'Hacked' where id = $1`, [tournamentSolo]),
    );
    assert.equal(upd.rowCount, 0);
    const { rows } = await c.query("select title from public.tournaments where id = $1", [tournamentSolo]);
    assert.equal(rows[0].title, "M5 Solo Cup");
  });

  it("nobody through the API can delete a tournament, and audit rows cannot be edited or removed", async () => {
    await expectFail(
      asRole(c, { role: "authenticated", uid: admin.id }, (qq) => qq(`delete from public.tournaments where id = $1`, [tournamentSolo])),
      /permission denied/,
    );
    await expectFail(
      asRole(c, { role: "authenticated", uid: admin.id }, (qq) => qq(`update public.admin_audit_logs set action = 'edited'`)),
      /permission denied/,
    );
    await expectFail(
      asRole(c, { role: "authenticated", uid: admin.id }, (qq) => qq(`delete from public.admin_audit_logs`)),
      /permission denied/,
    );
  });

  it("an admin can record an audit event through the RPC (used by the export), and it stores the actor", async () => {
    const rows = await asRole(c, { role: "authenticated", uid: admin.id }, async (qq) => {
      const r = await qq(
        `select public.record_admin_audit_event('registrations.exported', 'registration_export', null, '{"row_count": 2}'::jsonb) as id`,
      );
      const stored = await qq(`select actor_id, action from public.admin_audit_logs where id = $1`, [r.rows[0].id]);
      return stored.rows;
    });
    assert.equal(rows[0].action, "registrations.exported");
    assert.equal(rows[0].actor_id, admin.id);
  });
});
