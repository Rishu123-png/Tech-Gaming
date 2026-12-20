import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import { freshDatabase, publishTestLegalVersions } from "./harness";
import { asUser, expectFail, makePlayer, makeTournament, type Q } from "./milestone-4-helpers";

/**
 * Milestone 4 Round 10: invitation limits and expiry, Player ID non-enumeration, suspended leaders,
 * withdrawal policy, inactive squads, TRUNCATE protection, and grants for every client-facing role.
 * Local PostgreSQL only. Owner-side steps simulate time or account state (the table owner can do this;
 * that is the documented limit of trigger-based protection).
 */

const clients: pg.Client[] = [];
after(async () => {
  for (const c of clients) await c.end().catch(() => {});
});

async function setup(db: string): Promise<pg.Client> {
  const c = await freshDatabase({ database: db });
  clients.push(c);
  await publishTestLegalVersions((s, p) => c.query(s, p));
  return c;
}

/** Owner-only: move a pending invitation's creation time back (simulates the passage of time). */
async function ageInvitation(c: pg.Client, invitationId: string, interval: string): Promise<void> {
  await c.query("alter table public.squad_invitations disable trigger squad_invitations_guard");
  try {
    await c.query(`update public.squad_invitations set created_at = now() - $2::interval where id = $1`, [invitationId, interval]);
  } finally {
    await c.query("alter table public.squad_invitations enable trigger squad_invitations_guard");
  }
}

async function expectSameError(p: Promise<unknown>, code: string) {
  await expectFail(p, new RegExp(`^${code}$`));
}

describe("Round 10: invitation rate limits and pending caps", () => {
  it("a leader is limited to 10 invitations per hour (the 11th is refused)", async () => {
    const c = await setup("tech_gamer_r10_rate");
    const q: Q = (s, p) => c.query(s, p);
    const leader = await makePlayer(c, "rl");
    const teamId = (await asUser(c, leader.id, "select public.create_squad($1) as id", ["Rate Squad"])).rows[0].id as string;
    for (let i = 0; i < 10; i++) {
      const target = await makePlayer(c, `rt${i}`);
      const { rows } = await asUser(c, leader.id, "select public.invite_to_squad($1, $2) as id", [teamId, target.publicId]);
      // Owner declines it, so the per-squad pending cap is not the limit under test.
      await q("update public.squad_invitations set status = 'declined', responded_at = now() where id = $1", [rows[0].id]);
    }
    const eleventh = await makePlayer(c, "rt-eleventh");
    await expectSameError(asUser(c, leader.id, "select public.invite_to_squad($1, $2)", [teamId, eleventh.publicId]), "INVITE_RATE_LIMITED");
  });

  it("a squad holds at most three pending invitations (the fourth is refused)", async () => {
    const c = await setup("tech_gamer_r10_squadcap");
    const leader = await makePlayer(c, "sc");
    const teamId = (await asUser(c, leader.id, "select public.create_squad($1) as id", ["Cap Squad"])).rows[0].id as string;
    for (let i = 0; i < 3; i++) {
      const t = await makePlayer(c, `sct${i}`);
      await asUser(c, leader.id, "select public.invite_to_squad($1, $2)", [teamId, t.publicId]);
    }
    const fourth = await makePlayer(c, "sct-fourth");
    await expectSameError(asUser(c, leader.id, "select public.invite_to_squad($1, $2)", [teamId, fourth.publicId]), "SQUAD_INVITATION_LIMIT");
  });

  it("a player has at most three pending invitations from any squads: the fourth looks like an unknown Player ID", async () => {
    const c = await setup("tech_gamer_r10_targetcap");
    const target = await makePlayer(c, "tgt");
    for (let i = 0; i < 3; i++) {
      const leader = await makePlayer(c, `tl${i}`);
      const teamId = (await asUser(c, leader.id, "select public.create_squad($1) as id", [`Target ${i}`])).rows[0].id as string;
      await asUser(c, leader.id, "select public.invite_to_squad($1, $2)", [teamId, target.publicId]);
    }
    const leader4 = await makePlayer(c, "tl-four");
    const team4 = (await asUser(c, leader4.id, "select public.create_squad($1) as id", ["Target four"])).rows[0].id as string;
    await expectSameError(asUser(c, leader4.id, "select public.invite_to_squad($1, $2)", [team4, target.publicId]), "PLAYER_UNAVAILABLE");
  });
});

describe("Round 10: invitation expiry (seven days)", () => {
  it("an invitation older than seven days cannot be accepted, is not listed, and is swept on the next invite", async () => {
    const c = await setup("tech_gamer_r10_expiry");
    const leader = await makePlayer(c, "ex");
    const teamId = (await asUser(c, leader.id, "select public.create_squad($1) as id", ["Expiry Squad"])).rows[0].id as string;
    const p = await makePlayer(c, "exp");
    const { rows } = await asUser(c, leader.id, "select public.invite_to_squad($1, $2) as id", [teamId, p.publicId]);
    const invitationId = rows[0].id as string;

    await ageInvitation(c, invitationId, "8 days");
    await expectSameError(asUser(c, p.id, "select public.respond_to_squad_invitation($1, true)", [invitationId]), "INVITATION_EXPIRED");
    const listed = await asUser(c, p.id, "select count(*)::int as n from public.list_my_squad_invitations()");
    assert.equal(listed.rows[0].n, 0, "stale invitations are not listed");

    // A new invitation to the same player succeeds, and sweeps the stale one to 'expired'.
    await asUser(c, leader.id, "select public.invite_to_squad($1, $2)", [teamId, p.publicId]);
    const old = await c.query("select status from public.squad_invitations where id = $1", [invitationId]);
    assert.equal(old.rows[0].status, "expired");
  });

  it("an invitation six days old is still acceptable", async () => {
    const c = await setup("tech_gamer_r10_expiry_ok");
    const leader = await makePlayer(c, "ok");
    const teamId = (await asUser(c, leader.id, "select public.create_squad($1) as id", ["Fresh Squad"])).rows[0].id as string;
    const p = await makePlayer(c, "okp");
    const { rows } = await asUser(c, leader.id, "select public.invite_to_squad($1, $2) as id", [teamId, p.publicId]);
    await ageInvitation(c, rows[0].id as string, "6 days");
    await asUser(c, p.id, "select public.respond_to_squad_invitation($1, true)", [rows[0].id]);
  });
});

describe("Round 10: Player ID non-enumeration", () => {
  it("unknown, ineligible, already-member and already-invited targets all return the same PLAYER_UNAVAILABLE", async () => {
    const c = await setup("tech_gamer_r10_enum");
    const leader = await makePlayer(c, "en");
    const teamId = (await asUser(c, leader.id, "select public.create_squad($1) as id", ["Enum Squad"])).rows[0].id as string;
    const invited = await makePlayer(c, "invited");
    await asUser(c, leader.id, "select public.invite_to_squad($1, $2)", [teamId, invited.publicId]);
    const ineligible = await makePlayer(c, "inelig", { ign: null });

    // An ID that exists nowhere (checked, so the test cannot pick a real one by accident).
    let ghost = "TG-000001";
    while ((await c.query("select 1 from public.profiles where public_id = $1", [ghost])).rowCount) {
      ghost = `TG-${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`;
    }

    const probes = [ghost, ineligible.publicId, invited.publicId, leader.publicId, "not-an-id"];
    const messages: string[] = [];
    for (const pid of probes) {
      try {
        await asUser(c, leader.id, "select public.invite_to_squad($1, $2)", [teamId, pid]);
        assert.fail(`expected refusal for ${pid}`);
      } catch (err) {
        messages.push((err as Error).message);
      }
    }
    assert.deepEqual([...new Set(messages)], ["PLAYER_UNAVAILABLE"], "every probe gets the same error");
  });
});

describe("Round 10: suspended leaders", () => {
  it("a suspended leader cannot invite, and a pending invitation from a suspended leader's squad cannot be accepted", async () => {
    const c = await setup("tech_gamer_r10_suspend");
    const leader = await makePlayer(c, "sl");
    const teamId = (await asUser(c, leader.id, "select public.create_squad($1) as id", ["Suspended Squad"])).rows[0].id as string;
    const p = await makePlayer(c, "slp");
    const { rows } = await asUser(c, leader.id, "select public.invite_to_squad($1, $2) as id", [teamId, p.publicId]);

    await c.query("update public.profiles set account_status = 'suspended' where id = $1", [leader.id]);
    const other = await makePlayer(c, "slo");
    await expectSameError(asUser(c, leader.id, "select public.invite_to_squad($1, $2)", [teamId, other.publicId]), "ACCOUNT_NOT_ACTIVE");
    await expectSameError(asUser(c, p.id, "select public.respond_to_squad_invitation($1, true)", [rows[0].id]), "TEAM_UNAVAILABLE");
  });
});

describe("Round 10: withdrawal tournament-status policy", () => {
  for (const status of ["cancelled", "live"]) {
    it(`withdrawal is refused once the tournament is ${status}`, async () => {
      const c = await setup(`tech_gamer_r10_status_${status}`);
      const q: Q = (s, p) => c.query(s, p);
      const t = await makeTournament(q, "solo");
      const p = await makePlayer(c, `st${status}`);
      const { rows } = await asUser(c, p.id, "select public.register_solo($1) as id", [t]);
      await q("update public.tournaments set status = $2 where id = $1", [t, status]);
      await expectSameError(asUser(c, p.id, "select public.withdraw_registration($1)", [rows[0].id]), "WITHDRAWAL_CLOSED");
      const { rows: r } = await asUser(c, p.id, "select (get_my_registrations()->0->>'can_withdraw')::boolean as w");
      assert.equal(r[0].w, false, "the entry is not offered for withdrawal");
    });
  }
});

describe("Round 10: inactive squads", () => {
  it("an inactive squad is hidden from the leader's squad list and cannot receive invitations", async () => {
    const c = await setup("tech_gamer_r10_inactive");
    const leader = await makePlayer(c, "ina");
    const teamId = (await asUser(c, leader.id, "select public.create_squad($1) as id", ["Retired Squad"])).rows[0].id as string;
    const before = await asUser(c, leader.id, "select jsonb_array_length(get_my_squads()) as n");
    assert.equal(before.rows[0].n, 1);
    await c.query("update public.teams set is_active = false where id = $1", [teamId]);
    const after = await asUser(c, leader.id, "select jsonb_array_length(get_my_squads()) as n");
    assert.equal(after.rows[0].n, 0, "inactive squads are not listed");
    const target = await makePlayer(c, "inat");
    await expectSameError(asUser(c, leader.id, "select public.invite_to_squad($1, $2)", [teamId, target.publicId]), "TEAM_NOT_FOUND");
  });
});

describe("Round 10: TRUNCATE protection and append-only records", () => {
  it("TRUNCATE is refused on registrations, registration_events and registration_members, even for the owner", async () => {
    const c = await setup("tech_gamer_r10_truncate");
    // Plain TRUNCATE is refused by PostgreSQL itself, because child tables reference registrations.
    await expectFail(c.query("truncate public.registrations"), /cannot truncate a table referenced in a foreign key|REGISTRATION_RECORDS_ARE_PERMANENT/);
    // CASCADE would empty the children, and their own TRUNCATE triggers refuse that.
    await expectFail(c.query("truncate public.registrations cascade"), /AUDIT_RECORDS_ARE_APPEND_ONLY|REGISTRATION_RECORDS_ARE_PERMANENT/);
    await expectFail(c.query("truncate public.registration_events"), /AUDIT_RECORDS_ARE_APPEND_ONLY/);
    await expectFail(c.query("truncate public.registration_members"), /AUDIT_RECORDS_ARE_APPEND_ONLY/);
  });
});

describe("Round 10: grants for every client-facing role", () => {
  const rpcs = [
    "create_squad(text)", "invite_to_squad(uuid,text)", "respond_to_squad_invitation(uuid,boolean)",
    "list_my_squad_invitations()", "get_my_squads()", "register_solo(uuid)", "register_squad(uuid,uuid)",
    "withdraw_registration(uuid)", "get_my_registrations()",
  ];

  it("only authenticated may EXECUTE the Milestone 4 RPCs (not public, anon or service_role)", async () => {
    const c = await setup("tech_gamer_r10_grants");
    for (const sig of rpcs) {
      for (const role of ["public", "anon", "service_role"]) {
        const { rows } = await c.query(
          "select has_function_privilege($1, ('public.' || $2)::regprocedure, 'EXECUTE') as p",
          [role, sig],
        );
        assert.equal(rows[0].p, false, `${role} must NOT execute ${sig}`);
      }
      const { rows } = await c.query(
        "select has_function_privilege('authenticated', ('public.' || $1)::regprocedure, 'EXECUTE') as p",
        [sig],
      );
      assert.equal(rows[0].p, true, `authenticated executes ${sig}`);
    }
  });

  it("the new tables grant nothing to public, anon, authenticated or service_role", async () => {
    const c = await setup("tech_gamer_r10_tablegrants");
    for (const t of ["squad_invitations", "registration_members", "registration_events"]) {
      for (const role of ["public", "anon", "authenticated", "service_role"]) {
        const { rows } = await c.query(
          "select has_table_privilege($1, ('public.' || $2)::regclass, 'SELECT,INSERT,UPDATE,DELETE') as p",
          [role, t],
        );
        assert.equal(rows[0].p, false, `${role} has no privilege on ${t}`);
      }
    }
  });

  it("the trigger functions are not executable by any client role", async () => {
    const c = await setup("tech_gamer_r10_trigfn");
    for (const fn of ["guard_registrations_lifecycle()", "guard_registration_append_only()", "guard_registration_no_truncate()", "guard_squad_invitations()"]) {
      for (const role of ["public", "anon", "authenticated", "service_role"]) {
        const { rows } = await c.query("select has_function_privilege($1, ('public.' || $2)::regprocedure, 'EXECUTE') as p", [role, fn]);
        assert.equal(rows[0].p, false, `${role} must NOT execute ${fn}`);
      }
    }
  });
});

describe("Round 10: every raised error code has a safe player-facing message", () => {
  it("every RAISE EXCEPTION code in the Milestone 4 migrations is mapped in src/lib/registration/errors.ts", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { REGISTRATION_ERROR_MESSAGES } = await import("../../src/lib/registration/errors");
    const root = process.cwd();
    const sources = [
      "supabase/migrations/20261218101000_milestone_4_registration.sql",
      "supabase/migrations/20261218101100_registration_lifecycle.sql",
      "supabase/migrations/20261218101200_registration_read_identity.sql",
      "supabase/migrations/20261218101300_registration_consent_and_hardening.sql",
    ].map((f) => readFileSync(join(root, f), "utf8")).join("\n");
    const codes = new Set<string>();
    // Codes raised with RAISE, and codes returned by the eligibility helper.
    for (const m of sources.matchAll(/(?:raise exception|return) '([A-Z_]+)'/g)) codes.add(m[1]);
    for (const m of sources.matchAll(/raise exception '%', v_reason/g)) void m;
    assert.ok(codes.size >= 20, `expected many codes, found ${codes.size}`);
    const missing = [...codes].filter((code) => !(code in REGISTRATION_ERROR_MESSAGES));
    assert.deepEqual(missing, [], "unmapped error codes");
  });
});

