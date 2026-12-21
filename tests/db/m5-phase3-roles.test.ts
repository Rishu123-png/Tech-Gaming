import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { asRole, freshDatabase, migrationsDir, publishTestLegalVersions } from "./harness";
import { asUser, expectFail, makePlayer, type Player, type Q } from "./milestone-4-helpers";

/**
 * Milestone 5, Phase 3: roles, Master Admin exclusivity, organiser lifecycle, tournament ownership, organiser
 * registrations, player isolation and the revenue-attribution foundation.
 * Local PostgreSQL only. Every permission is checked as the real `anon` / `authenticated` roles with JWT claims,
 * so RLS, grants, triggers and function checks decide the result. Nothing here touches a hosted project.
 */

const clients: pg.Client[] = [];
after(async () => {
  for (const cl of clients) await cl.end().catch(() => {});
});

let c: pg.Client;
let q: Q;

let master: Player;
let masterOrgId: string;
let orgA: Player;
let orgAId: string;
let orgB: Player;
let orgBId: string;
let orgSusp: Player;
let orgSuspId: string;
let orgC: Player;
let orgCId: string;
let p1: Player;
let p2: Player;
let regId: string;
let tournamentA: string;
let tournamentB: string;
let draftA: string;

async function createOrganiser(actor: Player, target: Player, name: string): Promise<string> {
  const { rows } = await asUser(c, actor.id, "select public.admin_create_organiser($1, $2) as id", [target.id, name]);
  return rows[0].id as string;
}

async function roleOf(id: string): Promise<string> {
  const { rows } = await c.query("select role from public.profiles where id = $1", [id]);
  return rows[0].role as string;
}

before(async () => {
  c = await freshDatabase({ database: "tech_gamer_m5_phase3", keepAuditTrigger: true });
  clients.push(c);
  q = (sql, params) => c.query(sql, params);
  await publishTestLegalVersions(q);

  master = await makePlayer(c, "master");
  const designated = await c.query("select public.designate_master_admin($1) as id", [master.id]);
  masterOrgId = designated.rows[0].id as string;

  orgA = await makePlayer(c, "orga");
  orgAId = await createOrganiser(master, orgA, "Org Alpha");
  orgB = await makePlayer(c, "orgb");
  orgBId = await createOrganiser(master, orgB, "Org Bravo");
  orgSusp = await makePlayer(c, "orgsusp");
  orgSuspId = await createOrganiser(master, orgSusp, "Org Suspended");
  orgC = await makePlayer(c, "orgc");
  orgCId = await createOrganiser(master, orgC, "Org Charlie");

  p1 = await makePlayer(c, "p1", { ign: "P1IGN", uid: "10000000011" });
  p2 = await makePlayer(c, "p2", { ign: "P2IGN", uid: "10000000012" });

  // Tournaments are owned by the organiser that creates them, through that organiser's own session.
  tournamentA = (
    await asUser(
      c,
      orgA.id,
      `insert into public.tournaments (slug, title, format, status, game, entry_fee_type, starts_at, registration_deadline, organiser_id)
       values ('p3-alpha-cup', 'Alpha Cup', 'solo', 'upcoming', 'free_fire', 'free', now() + interval '10 days', now() + interval '5 days', public.current_organiser_id())
       returning id`,
    )
  ).rows[0].id as string;
  tournamentB = (
    await asUser(
      c,
      orgB.id,
      `insert into public.tournaments (slug, title, format, status, game, entry_fee_type, starts_at, registration_deadline, organiser_id)
       values ('p3-bravo-cup', 'Bravo Cup', 'solo', 'upcoming', 'free_fire', 'free', now() + interval '10 days', now() + interval '5 days', public.current_organiser_id())
       returning id`,
    )
  ).rows[0].id as string;
  draftA = (
    await asUser(
      c,
      orgA.id,
      `insert into public.tournaments (slug, title, format, status, organiser_id)
       values ('p3-alpha-draft', 'Alpha Draft', 'solo', 'draft', public.current_organiser_id())
       returning id`,
    )
  ).rows[0].id as string;

  regId = (await asUser(c, p1.id, "select public.register_solo($1) as id", [tournamentA])).rows[0].id as string;
});

describe("Phase 3: Master Admin exclusivity and owner-only designation", () => {
  it("the owner designation created exactly one Master Admin with an organiser identity", async () => {
    assert.equal(await roleOf(master.id), "admin");
    const { rows } = await c.query("select count(*)::int as n from public.profiles where role = 'admin'");
    assert.equal(rows[0].n, 1);
    const org = await c.query("select status, profile_id from public.organisers where id = $1", [masterOrgId]);
    assert.equal(org.rows[0].status, "active");
    assert.equal(org.rows[0].profile_id, master.id);
  });

  it("a second designation is refused (MASTER_ADMIN_EXISTS)", async () => {
    await expectFail(c.query("select public.designate_master_admin($1)", [p2.id]), /MASTER_ADMIN_EXISTS/);
    assert.equal(await roleOf(p2.id), "player");
  });

  it("the unique index refuses a second admin row even if the guard flag is set directly", async () => {
    await c.query("begin");
    try {
      await c.query("select set_config('app.role_change_authorised', 'yes', true)");
      await expectFail(c.query("update public.profiles set role = 'admin' where id = $1", [p2.id]), /profiles_single_master_admin_key|duplicate key/);
    } finally {
      await c.query("rollback");
    }
    assert.equal(await roleOf(p2.id), "player");
  });

  it("a role change without the authorisation flag is refused, even for the owner session", async () => {
    await expectFail(c.query("update public.profiles set role = 'organiser' where id = $1", [p2.id]), /ROLE_CHANGE_NOT_AUTHORISED/);
    assert.equal(await roleOf(p2.id), "player");
  });

  it("designate_master_admin is not executable by anon, authenticated, service_role or PUBLIC", async () => {
    const { rows } = await c.query(
      `select has_function_privilege('anon', 'public.designate_master_admin(uuid,text)', 'EXECUTE') as anon,
              has_function_privilege('authenticated', 'public.designate_master_admin(uuid,text)', 'EXECUTE') as auth,
              has_function_privilege('service_role', 'public.designate_master_admin(uuid,text)', 'EXECUTE') as svc,
              has_function_privilege('public', 'public.designate_master_admin(uuid,text)', 'EXECUTE') as pub`,
    );
    assert.deepEqual(rows[0], { anon: false, auth: false, svc: false, pub: false });
    await expectFail(asRole(c, { role: "authenticated", uid: master.id }, (qq) => qq("select public.designate_master_admin($1)", [p2.id])), /permission denied/);
  });

  it("the designation audit row names the database owner as actor and the designated profile as target, never as actor", async () => {
    const { rows } = await c.query(
      "select actor_id, target_type, target_id, details from public.admin_audit_logs where action = 'master_admin.designated' and target_id = $1",
      [master.id],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].actor_id, null, "no authenticated user exists for an owner session, so no actor is invented");
    assert.equal(rows[0].target_type, "profile");
    assert.equal(rows[0].target_id, master.id);
    assert.equal(rows[0].details.actor_kind, "database_owner");
    assert.equal(rows[0].details.source, "owner_designation");
    assert.equal(rows[0].details.target_profile_id, master.id);
    assert.equal(rows[0].details.auth_uid_present, false);
  });

  it("an audit row with no actor is refused for every action except the owner designation", async () => {
    await expectFail(
      c.query("insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details) values (null, 'organiser.created', 'organiser', 'x', '{}'::jsonb)"),
      /admin_audit_logs_actor_required/,
    );
    await expectFail(
      c.query("insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details) values (null, 'master_admin.designated', 'profile', 'x', '{\"actor_kind\":\"client\"}'::jsonb)"),
      /admin_audit_logs_actor_required/,
    );
  });

  it("the Master Admin's organiser identity cannot be removed (it can only be suspended)", async () => {
    await expectFail(asUser(c, master.id, "select public.admin_remove_organiser($1)", [masterOrgId]), /MASTER_ADMIN_IDENTITY/);
    assert.equal(await roleOf(master.id), "admin");
  });
});

describe("Phase 3: client role escalation is refused", () => {
  it("a player cannot set their own role to admin or organiser", async () => {
    for (const role of ["admin", "organiser"]) {
      await expectFail(
        asRole(c, { role: "authenticated", uid: p1.id }, (qq) => qq("update public.profiles set role = $1 where id = auth.uid()", [role])),
        /permission denied for table profiles|FIELD_NOT_EDITABLE/,
      );
    }
    assert.equal(await roleOf(p1.id), "player");
  });

  it("an organiser cannot promote themselves or anyone else", async () => {
    await expectFail(
      asRole(c, { role: "authenticated", uid: orgA.id }, (qq) => qq("update public.profiles set role = 'admin' where id = auth.uid()")),
      /permission denied for table profiles|FIELD_NOT_EDITABLE/,
    );
    await expectFail(asUser(c, orgA.id, "select public.admin_create_organiser($1, $2)", [p2.id, "Escalated"]), /ADMIN_REQUIRED/);
    assert.equal(await roleOf(p2.id), "player");
    assert.equal(await roleOf(orgA.id), "organiser");
  });

  it("an organiser cannot write the organisers table directly", async () => {
    await expectFail(
      asUser(c, orgA.id, "insert into public.organisers (profile_id, display_name) values ($1, 'Sneaky')", [p2.id]),
      /permission denied for table organisers/,
    );
    await expectFail(
      asUser(c, orgA.id, "update public.organisers set status = 'active' where id = $1", [orgAId]),
      /permission denied for table organisers/,
    );
  });

  it("a player cannot create an organiser (the Master Admin approves; no self-registration path)", async () => {
    await expectFail(asUser(c, p1.id, "select public.admin_create_organiser($1, $2)", [p2.id, "Player Org"]), /ADMIN_REQUIRED/);
    assert.equal(await roleOf(p2.id), "player");
  });

  it("the Master Admin cannot appoint themselves as a second organiser identity", async () => {
    await expectFail(asUser(c, master.id, "select public.admin_create_organiser($1, $2)", [master.id, "Self"]), /SELF_ORGANISER_NOT_ALLOWED/);
  });
});

describe("Phase 3: organiser creation, suspension and removal", () => {
  it("the Master Admin approved an active, verified player as an organiser (role + organiser row + audit)", async () => {
    assert.equal(await roleOf(orgA.id), "organiser");
    const { rows } = await c.query("select status, display_name from public.organisers where id = $1", [orgAId]);
    assert.deepEqual(rows[0], { status: "active", display_name: "Org Alpha" });
    const audit = await c.query("select actor_id from public.admin_audit_logs where action = 'organiser.created' and target_id = $1", [orgAId]);
    assert.equal(audit.rows[0].actor_id, master.id);
  });

  it("only eligible profiles can be approved: an existing organiser or an unverified account is refused", async () => {
    await expectFail(asUser(c, master.id, "select public.admin_create_organiser($1, $2)", [orgA.id, "Again"]), /PROFILE_NOT_ELIGIBLE/);
    const unverified = await makePlayer(c, "unverified", { verified: false });
    await expectFail(asUser(c, master.id, "select public.admin_create_organiser($1, $2)", [unverified.id, "Unverified"]), /PROFILE_NOT_VERIFIED/);
    assert.equal(await roleOf(unverified.id), "player");
  });

  it("a suspended account cannot be approved as an organiser", async () => {
    const suspended = await makePlayer(c, "suspended-player");
    await c.query("update public.profiles set account_status = 'suspended' where id = $1", [suspended.id]);
    await expectFail(asUser(c, master.id, "select public.admin_create_organiser($1, $2)", [suspended.id, "Suspended"]), /PROFILE_NOT_ACTIVE/);
  });

  it("the Master Admin suspends an organiser: access is refused and the audit row is written", async () => {
    await asUser(c, master.id, "select public.admin_set_organiser_status($1, 'suspended')", [orgSuspId]);
    const { rows } = await c.query("select status from public.organisers where id = $1", [orgSuspId]);
    assert.equal(rows[0].status, "suspended");
    const audit = await c.query("select count(*)::int as n from public.admin_audit_logs where action = 'organiser.suspended' and target_id = $1", [orgSuspId]);
    assert.equal(audit.rows[0].n, 1);

    const current = await asUser(c, orgSusp.id, "select public.current_organiser_id() as id");
    assert.equal(current.rows[0].id, null);
    await expectFail(
      asUser(c, orgSusp.id, "insert into public.tournaments (slug, title, format, status, organiser_id) values ('susp-cup', 'Susp Cup', 'solo', 'draft', $1)", [orgSuspId]),
      /row-level security|ORGANISER_NOT_ACTIVE/,
    );
    await expectFail(asUser(c, orgSusp.id, "select * from public.list_organiser_registrations($1)", [tournamentA]), /ORGANISER_REQUIRED/);
  });

  it("while suspended, the organiser cannot edit their own tournament, but the Master Admin still can; reinstatement restores access", async () => {
    await asUser(c, master.id, "select public.admin_set_organiser_status($1, 'active')", [orgSuspId]);
    const made = await asUser(
      c,
      orgSusp.id,
      "insert into public.tournaments (slug, title, format, status, organiser_id) values ('susp-owned', 'Owned Then Suspended', 'solo', 'draft', public.current_organiser_id()) returning id",
    );
    const suspT = made.rows[0].id as string;
    await asUser(c, master.id, "select public.admin_set_organiser_status($1, 'suspended')", [orgSuspId]);
    const denied = await asUser(c, orgSusp.id, "update public.tournaments set title = 'Blocked' where id = $1 returning id", [suspT]);
    assert.equal(denied.rowCount, 0);
    const admin = await asUser(c, master.id, "update public.tournaments set title = 'Admin Kept' where id = $1 returning id", [suspT]);
    assert.equal(admin.rowCount, 1);
    await asUser(c, master.id, "select public.admin_set_organiser_status($1, 'active')", [orgSuspId]);
    const back = await asUser(c, orgSusp.id, "select public.current_organiser_id() as id");
    assert.equal(back.rows[0].id, orgSuspId, "reinstated organiser is active again");
    await asUser(c, master.id, "select public.admin_set_organiser_status($1, 'suspended')", [orgSuspId]);
    await asUser(c, master.id, "select public.admin_set_organiser_status($1, 'active')", [orgSuspId]);
  });

  it("a status other than active or suspended is refused", async () => {
    await expectFail(asUser(c, master.id, "select public.admin_set_organiser_status($1, 'deleted')", [orgSuspId]), /INVALID_STATUS/);
  });

  it("an organiser cannot change their own status", async () => {
    await expectFail(asUser(c, orgA.id, "select public.admin_set_organiser_status($1, 'active')", [orgAId]), /ADMIN_REQUIRED/);
  });

  it("removing an organiser lowers the role to player, keeps the record, and writes an audit row", async () => {
    const removed = await createOrganiser(master, await makePlayer(c, "to-remove"), "Temp Org");
    const { rows: prof } = await c.query("select profile_id from public.organisers where id = $1", [removed]);
    await asUser(c, master.id, "select public.admin_remove_organiser($1)", [removed]);
    assert.equal(await roleOf(prof[0].profile_id), "player");
    const { rows } = await c.query("select status from public.organisers where id = $1", [removed]);
    assert.equal(rows[0].status, "removed");
    const audit = await c.query("select count(*)::int as n from public.admin_audit_logs where action = 'organiser.removed' and target_id = $1", [removed]);
    assert.equal(audit.rows[0].n, 1);
  });

  it("a removed organiser's session has no organiser identity and the ownership stays on record", async () => {
    // orgB is removed from the platform; their tournament keeps its owner, but their session can no longer act.
    await asUser(c, master.id, "select public.admin_remove_organiser($1)", [orgBId]);
    assert.equal(await roleOf(orgB.id), "player");
    const current = await asUser(c, orgB.id, "select public.current_organiser_id() as id");
    assert.equal(current.rows[0].id, null);
    const { rows } = await c.query("select organiser_id from public.tournaments where id = $1", [tournamentB]);
    assert.equal(rows[0].organiser_id, orgBId);
    const after = await asUser(c, orgB.id, "update public.tournaments set title = 'Gone' where id = $1 returning id", [tournamentB]);
    assert.equal(after.rowCount, 0);
  });
});

describe("Phase 3: tournament ownership", () => {
  it("every new tournament needs an active owner, for every role (including the owner session)", async () => {
    await expectFail(
      c.query("insert into public.tournaments (slug, title, format) values ('p3-no-owner', 'No Owner', 'solo')"),
      /TOURNAMENT_OWNER_REQUIRED/,
    );
    await expectFail(
      asUser(c, master.id, "insert into public.tournaments (slug, title, format) values ('p3-no-owner-2', 'No Owner', 'solo')"),
      /TOURNAMENT_OWNER_REQUIRED|row-level security/,
    );
  });

  it("an organiser's tournament is linked to that organiser's identity, and the audit row records the organiser role", async () => {
    const { rows } = await c.query("select organiser_id from public.tournaments where id = $1", [tournamentA]);
    assert.equal(rows[0].organiser_id, orgAId);
    const audit = await c.query("select details from public.admin_audit_logs where action = 'tournament.created' and target_id = $1", [tournamentA]);
    assert.equal(audit.rows[0].details.actor_role, "organiser");
    assert.equal(audit.rows[0].details.organiser_id, orgAId);
  });

  it("an organiser cannot create a tournament owned by another organiser", async () => {
    await expectFail(
      asUser(c, orgA.id, "insert into public.tournaments (slug, title, format, status, organiser_id) values ('p3-steal', 'Steal', 'solo', 'draft', $1)", [orgCId]),
      /row-level security/,
    );
  });

  it("an organiser can edit their own tournament and cannot touch another organiser's (0 rows, nothing changes)", async () => {
    const own = await asUser(c, orgA.id, "update public.tournaments set title = 'Alpha Cup Renamed' where id = $1 returning id", [tournamentA]);
    assert.equal(own.rowCount, 1);
    const other = await asUser(c, orgA.id, "update public.tournaments set title = 'Hijacked' where id = $1 returning id", [tournamentB]);
    assert.equal(other.rowCount, 0);
    const { rows } = await c.query("select title from public.tournaments where id = $1", [tournamentB]);
    assert.equal(rows[0].title, "Bravo Cup");
  });

  it("an organiser cannot transfer their tournament to another organiser or clear its owner", async () => {
    await expectFail(
      asUser(c, orgA.id, "update public.tournaments set organiser_id = $1 where id = $2", [orgCId, tournamentA]),
      /row-level security|TOURNAMENT_OWNER_LOCKED/,
    );
    await expectFail(
      asUser(c, orgA.id, "update public.tournaments set organiser_id = null where id = $1", [tournamentA]),
      /row-level security|TOURNAMENT_OWNER_REQUIRED|TOURNAMENT_OWNER_LOCKED/,
    );
    const { rows } = await c.query("select organiser_id from public.tournaments where id = $1", [tournamentA]);
    assert.equal(rows[0].organiser_id, orgAId);
  });

  it("the Master Admin administers every tournament, including other organisers' drafts", async () => {
    const { rows } = await asUser(c, master.id, "select count(*)::int as n from public.tournaments where id in ($1, $2, $3)", [tournamentA, tournamentB, draftA]);
    assert.equal(rows[0].n, 3);
    const upd = await asUser(c, master.id, "update public.tournaments set title = 'Admin Edited' where id = $1 returning id", [tournamentA]);
    assert.equal(upd.rowCount, 1);
    await asUser(c, master.id, "update public.tournaments set title = 'Alpha Cup Renamed' where id = $1", [tournamentA]);
  });

  it("only the Master Admin can assign an owner (organisers are refused)", async () => {
    await expectFail(asUser(c, orgA.id, "select public.admin_assign_tournament_owner($1, $2)", [tournamentB, orgAId]), /ADMIN_REQUIRED/);
  });
});

describe("Phase 3: legacy tournaments and the safe migration path", () => {
  it("rows created before ownership stay unowned: no owner is guessed, organisers cannot edit them, the Master Admin can, and assignment links an owner", async () => {
    const db = await freshDatabase({ database: "tech_gamer_m5_phase3_legacy", stopBefore: "20261221130000" });
    clients.push(db);
    const dq: Q = (sql, params) => db.query(sql, params);
    await publishTestLegalVersions(dq);
    const legacy = await db.query(
      "insert into public.tournaments (slug, title, format, status) values ('legacy-cup', 'Legacy Cup', 'solo', 'upcoming') returning id",
    );
    const legacyId = legacy.rows[0].id as string;

    // Apply the Phase 3 files in order, exactly as a migration run would.
    for (const f of ["20261221130000_m5_roles_and_organisers.sql", "20261221130100_m5_tournament_ownership.sql", "20261221130200_m5_role_management_functions.sql"]) {
      await db.query(readFileSync(join(migrationsDir, f), "utf8"));
    }
    const { rows } = await db.query("select organiser_id from public.tournaments where id = $1", [legacyId]);
    assert.equal(rows[0].organiser_id, null, "no owner is guessed or defaulted");

    const master2 = await makePlayer(db, "legacy-master");
    await db.query("select public.designate_master_admin($1)", [master2.id]);
    const org = await makePlayer(db, "legacy-org");
    const orgLegacyId = (await asUser(db, master2.id, "select public.admin_create_organiser($1, $2) as id", [org.id, "Legacy Org"])).rows[0].id as string;

    // Non-draft tournaments are public (unchanged Milestone 2-5 rule), so the legacy row is readable by all;
    // what Phase 3 changes is that no organiser can EDIT a row they do not own.
    const asOrg = await asUser(db, org.id, "update public.tournaments set title = 'Grabbed' where id = $1 returning id", [legacyId]);
    assert.equal(asOrg.rowCount, 0, "an organiser cannot edit a legacy tournament they do not own");
    const asMaster = await asUser(db, master2.id, "select id from public.tournaments where id = $1", [legacyId]);
    assert.equal(asMaster.rowCount, 1);

    // Legacy claim attempts by an organiser are refused: the row is invisible to the organiser's UPDATE policy.
    const claim = await asUser(db, org.id, "update public.tournaments set organiser_id = $2 where id = $1 returning id", [legacyId, orgLegacyId]);
    assert.equal(claim.rowCount, 0, "an organiser cannot claim a legacy tournament");
    const stillUnowned = await db.query("select organiser_id from public.tournaments where id = $1", [legacyId]);
    assert.equal(stillUnowned.rows[0].organiser_id, null);

    const before = await db.query("select title, status, format, entry_fee_type, starts_at, slug from public.tournaments where id = $1", [legacyId]);
    await asUser(db, master2.id, "select public.admin_assign_tournament_owner($1, $2)", [legacyId, orgLegacyId]);
    const afterAssign = await db.query("select title, status, format, entry_fee_type, starts_at, slug from public.tournaments where id = $1", [legacyId]);
    assert.deepEqual(afterAssign.rows[0], before.rows[0], "assignment changes only organiser_id");
    const after = await asUser(db, org.id, "update public.tournaments set title = 'Legacy Cup Claimed' where id = $1 returning id", [legacyId]);
    assert.equal(after.rowCount, 1, "after explicit assignment the owner can edit it");

    const audit = await db.query(
      "select actor_id, details from public.admin_audit_logs where action = 'tournament.owner_assigned' and target_id = $1",
      [legacyId],
    );
    assert.equal(audit.rows.length, 1, "assignment writes one meaningful audit row");
    assert.equal(audit.rows[0].actor_id, master2.id, "the actor is the signed-in Master Admin");
    assert.equal(audit.rows[0].details.organiser_id, orgLegacyId);
    assert.equal(audit.rows[0].details.source, "legacy_assignment");
  });

  it("assignment is refused for an already-owned tournament, a missing or suspended organiser, and changes nothing else", async () => {
    const db = await freshDatabase({ database: "tech_gamer_m5_phase3_assign", stopBefore: "20261221130000" });
    clients.push(db);
    await publishTestLegalVersions((sql, params) => db.query(sql, params));
    const row = await db.query(
      "insert into public.tournaments (slug, title, format, status) values ('assign-cup', 'Assign Cup', 'solo', 'upcoming') returning id",
    );
    const tid = row.rows[0].id as string;
    for (const f of ["20261221130000_m5_roles_and_organisers.sql", "20261221130100_m5_tournament_ownership.sql", "20261221130200_m5_role_management_functions.sql"]) {
      await db.query(readFileSync(join(migrationsDir, f), "utf8"));
    }
    const admin = await makePlayer(db, "assign-master");
    await db.query("select public.designate_master_admin($1)", [admin.id]);
    const pa = await makePlayer(db, "assign-org-a");
    const pb = await makePlayer(db, "assign-org-b");
    const oa = (await asUser(db, admin.id, "select public.admin_create_organiser($1, $2) as id", [pa.id, "Assign A"])).rows[0].id as string;
    const ob = (await asUser(db, admin.id, "select public.admin_create_organiser($1, $2) as id", [pb.id, "Assign B"])).rows[0].id as string;

    const before = await db.query("select title, status, format, entry_fee_type, starts_at, slug, registration_deadline from public.tournaments where id = $1", [tid]);

    // Missing organiser and unknown tournament are refused before any write.
    await expectFail(asUser(db, admin.id, "select public.admin_assign_tournament_owner($1, $2)", [tid, "00000000-0000-4000-8000-000000000999"]), /ORGANISER_NOT_FOUND/);
    await expectFail(asUser(db, admin.id, "select public.admin_assign_tournament_owner($1, $2)", ["00000000-0000-4000-8000-000000000998", oa]), /TOURNAMENT_NOT_FOUND/);

    // A suspended organiser cannot be assigned a tournament.
    await asUser(db, admin.id, "select public.admin_set_organiser_status($1, 'suspended')", [ob]);
    await expectFail(asUser(db, admin.id, "select public.admin_assign_tournament_owner($1, $2)", [tid, ob]), /ORGANISER_NOT_ACTIVE/);
    await asUser(db, admin.id, "select public.admin_set_organiser_status($1, 'active')", [ob]);

    // A valid assignment succeeds once.
    await asUser(db, admin.id, "select public.admin_assign_tournament_owner($1, $2)", [tid, oa]);

    // Duplicate assignment is refused, even for the Master Admin, and the original owner is kept.
    await expectFail(asUser(db, admin.id, "select public.admin_assign_tournament_owner($1, $2)", [tid, ob]), /TOURNAMENT_ALREADY_OWNED/);
    const owner = await db.query("select organiser_id from public.tournaments where id = $1", [tid]);
    assert.equal(owner.rows[0].organiser_id, oa);

    const after = await db.query("select title, status, format, entry_fee_type, starts_at, slug, registration_deadline from public.tournaments where id = $1", [tid]);
    assert.deepEqual(after.rows[0], before.rows[0], "assignment changes only organiser_id");

    const assigned = await db.query("select count(*)::int as n from public.admin_audit_logs where action = 'tournament.owner_assigned' and target_id = $1", [tid]);
    assert.equal(assigned.rows[0].n, 1, "refused attempts write no owner_assigned audit row");
  });
});

describe("Phase 3: organiser registrations (own tournament only) and M4 workflow", () => {
  it("the owner organiser sees the registrations of their tournament with the fields needed to run it", async () => {
    const { rows } = await asUser(c, orgA.id, "select * from public.list_organiser_registrations($1)", [tournamentA]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].registration_id, regId);
    assert.equal(rows[0].free_fire_ign, "P1IGN");
    assert.equal(rows[0].free_fire_uid, "10000000011");
    assert.equal(rows[0].registration_status, "submitted", "M4 lifecycle: a new solo entry is submitted");
    assert.ok(!("instagram_username" in rows[0]), "no contact fields are returned");
    assert.ok(!("kick_username" in rows[0]));
  });

  it("another organiser cannot read this tournament's registrations (ORGANISER_REQUIRED)", async () => {
    await expectFail(asUser(c, orgB.id, "select * from public.list_organiser_registrations($1)", [tournamentA]), /ORGANISER_REQUIRED/);
  });

  it("a player cannot read registrations through the organiser function, and anon is refused", async () => {
    await expectFail(asUser(c, p1.id, "select * from public.list_organiser_registrations($1)", [tournamentA]), /ORGANISER_REQUIRED/);
    await expectFail(
      asRole(c, { role: "anon" }, (qq) => qq("select * from public.list_organiser_registrations($1)", [tournamentA])),
      /permission denied/,
    );
  });

  it("the Master Admin can read any tournament's registrations", async () => {
    const { rows } = await asUser(c, master.id, "select * from public.list_organiser_registrations($1)", [tournamentA]);
    assert.equal(rows.length, 1);
  });

  it("the M4 registration workflow still works on an organiser's tournament (register, then withdraw)", async () => {
    await asUser(c, p2.id, "select public.register_solo($1)", [tournamentA]);
    const { rows } = await asUser(c, p2.id, "select id from public.registrations where tournament_id = $1", [tournamentA]);
    assert.equal(rows.length, 1);
    await asUser(c, p2.id, "select public.withdraw_registration($1)", [rows[0].id]);
    const after = await asUser(c, p2.id, "select status from public.registrations where id = $1", [rows[0].id]);
    assert.equal(after.rows[0].status, "withdrawn");
  });
});

describe("Phase 3: player isolation, public visibility and navigation data", () => {
  it("a player sees only their own profile row", async () => {
    const { rows } = await asUser(c, p1.id, "select id from public.profiles");
    assert.deepEqual(rows.map((r) => r.id), [p1.id]);
  });

  it("a player sees no organiser records, and an organiser sees only their own", async () => {
    const asPlayer = await asUser(c, p1.id, "select id from public.organisers");
    assert.equal(asPlayer.rowCount, 0);
    const asOrg = await asUser(c, orgA.id, "select id from public.organisers");
    assert.deepEqual(asOrg.rows.map((r) => r.id), [orgAId]);
  });

  it("the public organiser list returns display names only: no profile ids, no status", async () => {
    const { rows } = await asUser(c, p1.id, "select * from public.list_active_organisers()");
    const names = rows.map((r) => r.display_name);
    assert.ok(names.includes("Org Alpha"));
    assert.deepEqual(Object.keys(rows[0]).sort(), ["display_name", "organiser_id"]);
    await expectFail(asRole(c, { role: "anon" }, (qq) => qq("select * from public.list_active_organisers()")), /permission denied/);
  });

  it("anonymous visitors see only published (non-draft) tournaments and no organiser drafts", async () => {
    const { rows } = await asRole(c, { role: "anon" }, (qq) => qq("select id from public.tournaments where id in ($1, $2, $3)", [tournamentA, tournamentB, draftA]));
    const ids = rows.map((r) => r.id).sort();
    assert.deepEqual(ids, [tournamentA, tournamentB].sort());
  });

  it("a player sees published tournaments of all organisers, but no organiser's drafts", async () => {
    const { rows } = await asUser(c, p1.id, "select id from public.tournaments where id in ($1, $2, $3)", [tournamentA, tournamentB, draftA]);
    assert.deepEqual(rows.map((r) => r.id).sort(), [tournamentA, tournamentB].sort());
  });

  it("an organiser sees their own drafts, but not another organiser's drafts", async () => {
    const own = await asUser(c, orgA.id, "select id from public.tournaments where id = $1", [draftA]);
    assert.equal(own.rowCount, 1);
    const other = await asUser(c, orgB.id, "select id from public.tournaments where id = $1", [draftA]);
    assert.equal(other.rowCount, 0);
  });

  it("a player cannot see the Master Admin's or another player's registrations beyond their own", async () => {
    const asPlayer = await asUser(c, p1.id, "select id from public.registrations");
    assert.ok(asPlayer.rows.every((r) => r.id === regId));
  });
});

describe("Phase 3: revenue-attribution foundation (neutral data only)", () => {
  it("an entry fee must belong to an organiser and a tournament; platform items may not name an organiser", async () => {
    await expectFail(
      c.query("insert into public.revenue_attributions (source_kind, ownership) values ('entry_fee', 'platform')"),
      /revenue_entry_fee_owner/,
    );
    await expectFail(
      c.query("insert into public.revenue_attributions (source_kind, ownership, organiser_id) values ('paid_item', 'platform', $1)", [orgAId]),
      /revenue_platform_items/,
    );
    await expectFail(
      c.query("insert into public.revenue_attributions (source_kind, ownership, organiser_id, tournament_id) values ('player_credit', 'player_credit', $1, $2)", [orgAId, tournamentA]),
      /revenue_player_credit/,
    );
  });

  it("no collection route can be recorded before the M9 decision", async () => {
    await expectFail(
      c.query(
        "insert into public.revenue_attributions (source_kind, ownership, organiser_id, tournament_id, collection_route) values ('entry_fee', 'organiser', $1, $2, 'upi')",
        [orgAId, tournamentA],
      ),
      /collection_route/,
    );
  });

  it("a valid entry-fee attribution is recorded against the owner organiser; the Master Admin can read it, others cannot", async () => {
    await c.query("begin");
    try {
      await c.query(
        "insert into public.revenue_attributions (source_kind, ownership, organiser_id, tournament_id) values ('entry_fee', 'organiser', $1, $2)",
        [orgAId, tournamentA],
      );
      const asMaster = await asUser(c, master.id, "select count(*)::int as n from public.revenue_attributions");
      assert.equal(asMaster.rows[0].n, 1);
      const asOrg = await asUser(c, orgA.id, "select count(*)::int as n from public.revenue_attributions");
      assert.equal(asOrg.rows[0].n, 0);
      const asPlayer = await asUser(c, p1.id, "select count(*)::int as n from public.revenue_attributions");
      assert.equal(asPlayer.rows[0].n, 0);
    } finally {
      await c.query("rollback");
    }
  });

  it("clients cannot write revenue attribution rows", async () => {
    await expectFail(
      asUser(c, master.id, "insert into public.revenue_attributions (source_kind, ownership) values ('paid_item', 'platform')"),
      /permission denied for table revenue_attributions/,
    );
  });
});

describe("Phase 3: email verification never grants a role", () => {
  it("a verified player is still a player until the owner designates or the Master Admin approves them", async () => {
    const verified = await makePlayer(c, "verified-only", { verified: true });
    assert.equal(await roleOf(verified.id), "player");
    const isAdmin = await asUser(c, verified.id, "select public.is_admin() as v");
    assert.equal(isAdmin.rows[0].v, false);
    const current = await asUser(c, verified.id, "select public.current_organiser_id() as id");
    assert.equal(current.rows[0].id, null);
  });

  it("is_admin() is true only for the Master Admin, not for an organiser", async () => {
    assert.equal((await asUser(c, master.id, "select public.is_admin() as v")).rows[0].v, true);
    assert.equal((await asUser(c, orgA.id, "select public.is_admin() as v")).rows[0].v, false);
  });
});
