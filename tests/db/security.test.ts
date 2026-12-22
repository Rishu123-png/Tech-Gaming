import { after, before, describe, it } from "node:test";
import { makeOrganiserFixture } from "./milestone-4-helpers";
import assert from "node:assert/strict";
import type pg from "pg";
import { asRole, confirmGuardianAsAnon, createAuthUser, freshDatabase, inRollback, minorMeta, newGuardianToken, onboardingMeta, publishTestLegalVersions, TEST_LEGAL_VERSION } from "./harness";

/**
 * Row Level Security and privilege tests.
 * Every check runs as the real database role a client would use (anon / authenticated)
 * with auth.uid() set from a JWT claim, inside a transaction that is rolled back.
 */

let seedOrganiserId = "";
let client: pg.Client;

async function expectDenied(p: Promise<unknown>) {
  await assert.rejects(p, (err: Error) => {
    assert.match(err.message, /permission denied/);
    return true;
  });
}
const ids: Record<"alice" | "bob" | "carol" | "dana" | "unverified" | "suspended", string> = {} as never;
let aliceTeamId: string;
let publishedTournamentId: string;
let draftTournamentId: string;
let aliceRegistrationId: string;
let bobRegistrationId: string;

async function expectFail(p: Promise<unknown>, pattern: RegExp) {
  await assert.rejects(p, (err: Error) => {
    assert.match(err.message, pattern);
    return true;
  });
}

const DANA_TOKEN = newGuardianToken();

before(async () => {
  client = await freshDatabase();
  const q = (sql: string, params?: unknown[]) => client.query(sql, params);
  await publishTestLegalVersions(q);

  ids.alice = await createAuthUser(q, { email: "alice@test.invalid", meta: onboardingMeta("Alice Test", "1998-05-01") });
  ids.bob = await createAuthUser(q, { email: "bob@test.invalid", meta: onboardingMeta("Bob Test", "1999-02-10") });
  // Google-style account: no onboarding metadata, so onboarding is incomplete.
  ids.carol = await createAuthUser(q, { email: "carol@test.invalid", meta: { provider: "google" } });
  // Under 18: the guardian confirms the emailed link, then the applicant completes onboarding.
  ids.dana = await createAuthUser(q, {
    email: "dana@test.invalid",
    meta: minorMeta("Dana Test", "2012-03-01", { email: "guardian.dana@test.invalid", token: DANA_TOKEN }),
  });
  await confirmGuardianAsAnon(client, DANA_TOKEN);
  await q("select public.apply_onboarding($1, 'Dana Test', '2012-03-01', $2, $2, true)", [ids.dana, TEST_LEGAL_VERSION]);
  ids.unverified = await createAuthUser(q, {
    email: "unverified@test.invalid",
    verified: false,
    meta: onboardingMeta("Unverified Test", "2000-01-01"),
  });
  ids.suspended = await createAuthUser(q, { email: "suspended@test.invalid", meta: onboardingMeta("Suspended Test", "1997-07-07") });
  await q("update public.profiles set account_status = 'suspended' where id = $1", [ids.suspended]);

  // Give Alice a Free Fire IGN, UID and social handle (owner-side setup, as an admin would seed data).
  await q(
    `update public.profiles set free_fire_ign = 'AliceFF', free_fire_uid = '123456789', instagram_username = 'alice_ig' where id = $1`,
    [ids.alice],
  );
  await q(`update public.profiles set free_fire_ign = 'BobFF', free_fire_uid = '987654321' where id = $1`, [ids.bob]);

  seedOrganiserId = await makeOrganiserFixture(q, "sec");
  const t = await q(
    `insert into public.tournaments (slug, title, format, status, is_demo, organiser_id)
     values ('test-published-squad', 'TEST Published Squad Cup', 'squad', 'upcoming', true, $1) returning id`,
    [seedOrganiserId],
  );
  publishedTournamentId = t.rows[0].id;
  const d = await q(
    `insert into public.tournaments (slug, title, format, status, organiser_id) values ('test-draft-cup', 'TEST Draft Cup', 'solo', 'draft', $1) returning id`,
    [seedOrganiserId],
  );
  draftTournamentId = d.rows[0].id;

  const team = await q(
    `insert into public.teams (name, leader_id) values ('Test Alpha', $1) returning id`,
    [ids.alice],
  );
  aliceTeamId = team.rows[0].id;
  await q(`insert into public.team_members (team_id, user_id, role) values ($1, $2, 'leader')`, [aliceTeamId, ids.alice]);

  const r1 = await q(
    `insert into public.registrations (tournament_id, format, team_id, public_player_id_snapshot, ign_snapshot, uid_snapshot, team_name_snapshot)
     values ($1, 'squad', $2, (select public_id from public.profiles where id = $3), 'AliceFF', '123456789', 'Test Alpha') returning id`,
    [publishedTournamentId, aliceTeamId, ids.alice],
  );
  aliceRegistrationId = r1.rows[0].id;
  const r2 = await q(
    `insert into public.registrations (tournament_id, format, player_id, public_player_id_snapshot, ign_snapshot, uid_snapshot)
     values ($1, 'solo', $2, (select public_id from public.profiles where id = $2), 'BobFF', '987654321') returning id`,
    [draftTournamentId, ids.bob],
  );
  bobRegistrationId = r2.rows[0].id;
});

after(async () => {
  await client?.end();
});

describe("profile ownership (RLS)", () => {
  it("a player can read their own private profile", async () => {
    const rows = await asRole(client, { role: "authenticated", uid: ids.alice }, async (q) =>
      (await q("select id, free_fire_uid, date_of_birth from public.profiles")).rows,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, ids.alice);
    assert.equal(rows[0].free_fire_uid, "123456789");
  });

  it("a player cannot read another player's profile (cross-user read returns nothing)", async () => {
    const rows = await asRole(client, { role: "authenticated", uid: ids.alice }, async (q) =>
      (await q("select id from public.profiles where id = $1", [ids.bob])).rows,
    );
    assert.equal(rows.length, 0);
  });

  it("a signed-out visitor cannot read the private profiles table at all", async () => {
    await expectFail(
      asRole(client, { role: "anon" }, (q) => q("select * from public.profiles")),
      /permission denied for table profiles/,
    );
  });

  it("H1: anonymous and signed-in clients cannot read the public directory view", async () => {
    await expectDenied(asRole(client, { role: "anon" }, (q) => q("select * from public.public_player_profiles")));
    await expectDenied(asRole(client, { role: "authenticated", uid: ids.alice }, (q) => q("select * from public.public_player_profiles")));
  });

  it("the directory view (owner check) exposes only Player ID, name and IGN, and only for active onboarded players", async () => {
    const rows = (await client.query("select * from public.public_player_profiles")).rows;
    assert.ok(rows.length >= 2);
    for (const row of rows) {
      assert.deepEqual(Object.keys(row).sort(), ["free_fire_ign", "player_name", "public_id"]);
      assert.match(row.public_id, /^TG-\d{6}$/);
    }
    const names = rows.map((r) => r.player_name);
    assert.ok(!names.includes("Carol"), "incomplete onboarding must not appear publicly");
    assert.ok(!names.includes("Suspended Test"), "suspended accounts must not appear publicly");
  });

  it("the directory view does not expose UID, date of birth or contact fields (owner check)", async () => {
    const rows = (await client.query("select * from public.public_player_profiles")).rows;
    for (const row of rows) {
      assert.ok(!("free_fire_uid" in row));
      assert.ok(!("date_of_birth" in row));
      assert.ok(!("instagram_username" in row));
    }
  });

  it("a player can update their own editable fields", async () => {
    const res = await asRole(client, { role: "authenticated", uid: ids.alice }, (q) =>
      q(
        `update public.profiles set player_name = 'Alice Renamed', free_fire_ign = 'AliceNew', instagram_username = 'alice.new', kick_username = 'alice_kick'
         where id = auth.uid() returning player_name, free_fire_ign, instagram_username, kick_username`,
      ),
    );
    assert.equal(res.rowCount, 1);
    assert.deepEqual(res.rows[0], { player_name: "Alice Renamed", free_fire_ign: "AliceNew", instagram_username: "alice.new", kick_username: "alice_kick" });
  });

  it("a player cannot modify another player's profile (update affects zero rows)", async () => {
    const res = await asRole(client, { role: "authenticated", uid: ids.alice }, (q) =>
      q("update public.profiles set player_name = 'Hijacked' where id = $1", [ids.bob]),
    );
    assert.equal(res.rowCount, 0);
    const check = await client.query("select player_name from public.profiles where id = $1", [ids.bob]);
    assert.equal(check.rows[0].player_name, "Bob Test");
  });

  it("a player cannot insert a profile for themselves or anyone else", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.carol }, (q) =>
        q("insert into public.profiles (id, public_id) values (gen_random_uuid(), 'TG-111111')"),
      ),
      /permission denied for table profiles/,
    );
  });

  it("a player cannot delete their own profile", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.alice }, (q) => q("delete from public.profiles where id = auth.uid()")),
      /permission denied for table profiles/,
    );
  });
});

describe("immutable and privileged fields", () => {
  const blocked: Array<[string, string]> = [
    ["public_id", "'TG-999999'"],
    ["role", "'admin'"],
    ["account_status", "'active'"],
    ["free_fire_uid", "'111222333'"],
    ["date_of_birth", "'1960-01-01'"],
    ["onboarding_completed_at", "now()"],
    ["id", "gen_random_uuid()"],
  ];

  for (const [column, value] of blocked) {
    it(`a player cannot change their own ${column}`, async () => {
      await expectFail(
        asRole(client, { role: "authenticated", uid: ids.alice }, (q) =>
          q(`update public.profiles set ${column} = ${value} where id = auth.uid()`),
        ),
        /permission denied for table profiles/,
      );
    });
  }

  it("a player cannot grant themselves admin through any path", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.alice }, (q) =>
        q("update public.profiles set role = 'admin', player_name = player_name where id = auth.uid()"),
      ),
      /permission denied for table profiles/,
    );
    const isAdmin = await asRole(client, { role: "authenticated", uid: ids.alice }, async (q) => (await q("select public.is_admin() as v")).rows[0].v);
    assert.equal(isAdmin, false);
  });

  it("the trigger guard blocks Player ID changes even if a column grant were widened", async () => {
    // Simulate a mistaken grant: the trigger must still refuse the change for client roles.
    await client.query("begin");
    try {
      await client.query("grant update (public_id) on public.profiles to authenticated");
      await client.query("set local role authenticated");
      await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: ids.alice })]);
      await expectFail(client.query("update public.profiles set public_id = 'TG-424242' where id = auth.uid()"), /FIELD_NOT_EDITABLE/);
    } finally {
      await client.query("rollback");
    }
  });
});

describe("account status and verification gates", () => {
  it("an unverified email address cannot edit the profile", async () => {
    const res = await asRole(client, { role: "authenticated", uid: ids.unverified }, (q) =>
      q("update public.profiles set player_name = 'Changed' where id = auth.uid()"),
    );
    assert.equal(res.rowCount, 0);
  });

  it("an unverified player cannot set a Free Fire UID", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.unverified }, (q) => q("select public.set_my_free_fire_uid('555666777')")),
      /EMAIL_NOT_VERIFIED/,
    );
  });

  it("a suspended player cannot edit their profile", async () => {
    const res = await asRole(client, { role: "authenticated", uid: ids.suspended }, (q) =>
      q("update public.profiles set player_name = 'Changed' where id = auth.uid()"),
    );
    assert.equal(res.rowCount, 0);
  });

  it("a suspended player cannot request a UID change", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.suspended }, (q) => q("select public.request_free_fire_uid_change('777888999', null)")),
      /ACCOUNT_NOT_ACTIVE|UID_NOT_SET/,
    );
  });
});

describe("terms acceptance and onboarding", () => {
  it("a signup carrying current versions records both acceptances with version and timestamp", async () => {
    const rows = await asRole(client, { role: "authenticated", uid: ids.alice }, async (q) =>
      (await q("select document_type, document_version, guardian_consent_confirmed, accepted_at from public.terms_acceptances order by document_type")).rows,
    );
    assert.deepEqual(rows.map((r) => [r.document_type, r.document_version]), [
      ["privacy", "test-legal-2026-12"],
      ["terms", "test-legal-2026-12"],
    ]);
    assert.ok(rows[0].accepted_at instanceof Date);
  });

  it("a player cannot read another player's acceptance history", async () => {
    const rows = await asRole(client, { role: "authenticated", uid: ids.alice }, async (q) =>
      (await q("select * from public.terms_acceptances where user_id = $1", [ids.bob])).rows,
    );
    assert.equal(rows.length, 0);
  });

  it("acceptance records cannot be written by clients", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.carol }, (q) =>
        q(`insert into public.terms_acceptances (user_id, document_type, document_version) values (auth.uid(), 'terms', 'test-legal-2026-12')`),
      ),
      /permission denied for table terms_acceptances/,
    );
  });

  it("a signup without onboarding data creates an incomplete profile (no dashboard access yet)", async () => {
    const res = await client.query("select onboarding_completed_at from public.profiles where id = $1", [ids.carol]);
    assert.equal(res.rows[0].onboarding_completed_at, null);
  });

  it("a Google-style player cannot complete onboarding with a stale terms version", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.carol }, (q) =>
        q("select public.complete_my_onboarding('Carol Test', '1995-04-04', 'draft-2020-01', 'test-legal-2026-12', false)"),
      ),
      /TERMS_VERSION_NOT_CURRENT/,
    );
  });

  it("a Google-style player cannot complete onboarding with an unknown privacy version", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.carol }, (q) =>
        q("select public.complete_my_onboarding('Carol Test', '1995-04-04', 'test-legal-2026-12', 'made-up', false)"),
      ),
      /PRIVACY_VERSION_NOT_CURRENT/,
    );
  });

  it("a Google-style player completes onboarding with the current versions, and both acceptances are recorded", async () => {
    // Verified inside the transaction; asRole then rolls back so the probe leaves no data behind.
    const inside = await asRole(client, { role: "authenticated", uid: ids.carol }, async (q) => {
      await q("select public.complete_my_onboarding('Carol Test', '1995-04-04', 'test-legal-2026-12', 'test-legal-2026-12', false)");
      const p = await q("select player_name, onboarding_completed_at from public.profiles where id = auth.uid()");
      const a = await q("select count(*)::int as n from public.terms_acceptances where user_id = auth.uid()");
      return { profile: p.rows[0], acceptances: a.rows[0].n };
    });
    assert.equal(inside.profile.player_name, "Carol Test");
    assert.ok(inside.profile.onboarding_completed_at instanceof Date);
    assert.equal(inside.acceptances, 2);

    const after = await client.query("select onboarding_completed_at from public.profiles where id = $1", [ids.carol]);
    assert.equal(after.rows[0].onboarding_completed_at, null, "the probe must not persist");
  });

  it("onboarding cannot be completed twice", async () => {
    // Complete Carol for real (owner context) so the second attempt hits the guard.
    await client.query(
      "select public.apply_onboarding($1, 'Carol Test', '1995-04-04', 'test-legal-2026-12', 'test-legal-2026-12', false)",
      [ids.carol],
    );
    await expectFail(
      client.query("select public.apply_onboarding($1, 'Carol Test', '1995-04-04', 'test-legal-2026-12', 'test-legal-2026-12', false)", [ids.carol]),
      /ONBOARDING_ALREADY_COMPLETE/,
    );
  });

  it("client roles cannot call the internal onboarding function for another user", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.alice }, (q) =>
        q("select public.apply_onboarding($1, 'Hijack', '1990-01-01', 'test-legal-2026-12', 'test-legal-2026-12', false)", [ids.bob]),
      ),
      /permission denied for function apply_onboarding/,
    );
  });

  it("a signup under 13 is refused and creates no account", async () => {
    await expectFail(
      client.query(
        "insert into auth.users (email, raw_user_meta_data) values ('young@test.invalid', $1::jsonb)",
        [JSON.stringify(onboardingMeta("Too Young", "2020-01-01"))],
      ),
      /AGE_NOT_ELIGIBLE/,
    );
    const res = await client.query("select count(*)::int as n from auth.users where email = 'young@test.invalid'");
    assert.equal(res.rows[0].n, 0);
  });

  it("a signup under 18 without guardian consent is refused", async () => {
    await expectFail(
      client.query(
        "insert into auth.users (email, raw_user_meta_data) values ('minor@test.invalid', $1::jsonb)",
        [JSON.stringify(onboardingMeta("Minor Test", "2012-03-01", false))],
      ),
      /GUARDIAN_CONSENT_REQUIRED/,
    );
  });

  it("a signup with a non-current legal version is refused", async () => {
    await expectFail(
      client.query(
        "insert into auth.users (email, raw_user_meta_data) values ('stale@test.invalid', $1::jsonb)",
        [JSON.stringify({ ...onboardingMeta("Stale Test", "1995-01-01"), tg_terms_version: "draft-2019-01" })],
      ),
      /TERMS_VERSION_NOT_CURRENT/,
    );
  });

  it("a signup with an invalid player name is refused", async () => {
    await expectFail(
      client.query(
        "insert into auth.users (email, raw_user_meta_data) values ('badname@test.invalid', $1::jsonb)",
        [JSON.stringify(onboardingMeta("<script>", "1995-01-01"))],
      ),
      /INVALID_PLAYER_NAME/,
    );
  });

  it("a minor whose guardian confirmed the link is onboarded and the confirmation is recorded", async () => {
    const rows = await client.query(
      "select guardian_consent_confirmed from public.terms_acceptances where user_id = $1",
      [ids.dana],
    );
    assert.ok(rows.rows.length === 2 && rows.rows.every((r) => r.guardian_consent_confirmed === true));
  });

  it("acceptance history is append-only for client roles", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.alice }, (q) => q("delete from public.terms_acceptances where user_id = auth.uid()")),
      /permission denied for table terms_acceptances/,
    );
  });
});

describe("tournament and squad foundation visibility", () => {
  it("anonymous visitors see published tournaments but not drafts", async () => {
    const rows = await asRole(client, { role: "anon" }, async (q) => (await q("select slug from public.tournaments order by slug")).rows);
    const slugs = rows.map((r) => r.slug);
    assert.ok(slugs.includes("test-published-squad"));
    assert.ok(!slugs.includes("test-draft-cup"));
  });

  it("a player sees their own squad and registration", async () => {
    const teams = await asRole(client, { role: "authenticated", uid: ids.alice }, async (q) => (await q("select id from public.teams")).rows);
    assert.equal(teams.length, 1);
    const regs = await asRole(client, { role: "authenticated", uid: ids.alice }, async (q) => (await q("select id from public.registrations")).rows);
    assert.deepEqual(regs.map((r) => r.id), [aliceRegistrationId]);
  });

  it("a player cannot see another squad's team or registrations", async () => {
    const teams = await asRole(client, { role: "authenticated", uid: ids.bob }, async (q) => (await q("select id from public.teams")).rows);
    assert.equal(teams.length, 0);
    const regs = await asRole(client, { role: "authenticated", uid: ids.bob }, async (q) => (await q("select id from public.registrations")).rows);
    assert.deepEqual(regs.map((r) => r.id), [bobRegistrationId]);
    assert.ok(!regs.some((r) => r.id === aliceRegistrationId));
  });

  it("clients cannot write tournaments, teams, registrations or match results", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.alice }, (q) =>
        q("insert into public.tournaments (slug, title, format, organiser_id) values ('hack-cup', 'Hack Cup', 'solo', $1)", [seedOrganiserId]),
      ),
      // Milestone 5 grants INSERT/UPDATE on tournaments to authenticated, so a non-admin is refused by the
      // admin-only RLS policy instead of the table grant. Either refusal means the client write is blocked.
      /permission denied for table tournaments|row-level security policy for table "tournaments"/,
    );
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.alice }, (q) => q("update public.registrations set ign_snapshot = 'x'")),
      /permission denied for table registrations/,
    );
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.alice }, (q) => q("insert into public.teams (name, leader_id) values ('Sneaky', auth.uid())")),
      /permission denied for table teams/,
    );
  });

  it("historical registrations keep their snapshots when a player changes IGN", async () => {
    await client.query("begin");
    try {
      await client.query("set local role authenticated");
      await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: ids.alice })]);
      await client.query("update public.profiles set free_fire_ign = 'AliceChanged' where id = auth.uid()");
      await client.query("reset role");
      const snap = await client.query("select ign_snapshot from public.registrations where id = $1", [aliceRegistrationId]);
      assert.equal(snap.rows[0].ign_snapshot, "AliceFF");
    } finally {
      await client.query("rollback");
    }
  });
});

describe("anonymous access to private tables", () => {
  for (const table of ["terms_acceptances", "uid_change_requests", "teams", "team_members", "registrations"]) {
    it(`anonymous visitors cannot read ${table}`, async () => {
      await expectFail(
        asRole(client, { role: "anon" }, (q) => q(`select * from public.${table}`)),
        new RegExp(`permission denied for table ${table}`),
      );
    });
  }
});

describe("legal publication gate", () => {
  it("a signup with the DRAFT terms placeholder is refused and creates no account", async () => {
    await expectFail(
      client.query(
        "insert into auth.users (email, raw_user_meta_data) values ('draftsignup@test.invalid', $1::jsonb)",
        [JSON.stringify({ ...onboardingMeta("Draft Signup", "1995-01-01"), tg_terms_version: "draft-2026-12" })],
      ),
      /TERMS_VERSION_NOT_CURRENT/,
    );
    const res = await client.query("select count(*)::int as n from auth.users where email = 'draftsignup@test.invalid'");
    assert.equal(res.rows[0].n, 0);
  });

  it("a signup with the DRAFT privacy placeholder is refused", async () => {
    await expectFail(
      client.query(
        "insert into auth.users (email, raw_user_meta_data) values ('draftprivacy@test.invalid', $1::jsonb)",
        [JSON.stringify({ ...onboardingMeta("Draft Privacy", "1995-01-01"), tg_privacy_version: "draft-2026-12" })],
      ),
      /PRIVACY_VERSION_NOT_CURRENT/,
    );
  });

  it("a player cannot complete onboarding with the DRAFT versions, and stays incomplete", async () => {
    const id = await createAuthUser(client.query.bind(client), { email: "draftplayer@test.invalid", meta: { provider: "google" } });
    await expectFail(
      asRole(client, { role: "authenticated", uid: id }, (q) =>
        q("select public.complete_my_onboarding('Draft Player', '1995-04-04', 'draft-2026-12', 'draft-2026-12', false)"),
      ),
      /TERMS_VERSION_NOT_CURRENT/,
    );
    const res = await client.query("select onboarding_completed_at from public.profiles where id = $1", [id]);
    assert.equal(res.rows[0].onboarding_completed_at, null);
  });

  it("defence in depth: even without the constraint, apply_onboarding refuses a current DRAFT", async () => {
    await inRollback(client, async (q) => {
      await q("alter table public.legal_document_versions drop constraint legal_current_must_be_published");
      // Clear the published terms as current first, so the rogue draft can take the single current slot.
      await q("update public.legal_document_versions set is_current = false where document_type = 'terms' and version = $1", [TEST_LEGAL_VERSION]);
      await q(
        `insert into public.legal_document_versions (document_type, version, title, status, is_current)
         values ('terms', 'rogue-draft-2026', 'Rogue draft', 'draft', true)`,
      );
      const id = await createAuthUser(q, { email: "roguedraft@test.invalid", meta: { provider: "google" } });
      await expectFail(
        q("select public.apply_onboarding($1, 'Rogue', '1995-04-04', 'rogue-draft-2026', $2, false)", [id, TEST_LEGAL_VERSION]),
        /TERMS_VERSION_NOT_CURRENT/,
      );
    });
  });

  it("the published version's title cannot be edited, even by the owner", async () => {
    await expectFail(
      inRollback(client, (q) =>
        q("update public.legal_document_versions set title = 'Rewritten after acceptance' where document_type = 'terms'"),
      ),
      /PUBLISHED_LEGAL_VERSION_IMMUTABLE/,
    );
  });

  it("a published version cannot be deleted", async () => {
    await expectFail(
      inRollback(client, (q) => q("delete from public.legal_document_versions where document_type = 'privacy'")),
      /PUBLISHED_LEGAL_VERSION_IMMUTABLE/,
    );
  });

  it("a retired version stops accepting new acceptances, while existing acceptance history remains", async () => {
    await inRollback(client, async (q) => {
      await q("update public.legal_document_versions set status = 'retired', is_current = false where document_type = 'terms'");
      const id = await createAuthUser(q, { email: "retiree@test.invalid", meta: { provider: "google" } });
      await expectFail(
        q("select public.apply_onboarding($1, 'Retiree', '1995-04-04', $2, $2, false)", [id, TEST_LEGAL_VERSION]),
        /TERMS_VERSION_NOT_CURRENT/,
      );
    });
    const kept = await client.query("select count(*)::int as n from public.terms_acceptances where document_version = $1", [TEST_LEGAL_VERSION]);
    assert.ok(kept.rows[0].n > 0, "acceptance history must survive");
  });

  it("clients cannot publish, edit or delete legal versions", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.alice }, (q) =>
        q("insert into public.legal_document_versions (document_type, version, title, status, is_current, published_at) values ('terms', 'self-made', 'Self made', 'published', true, now())"),
      ),
      /permission denied for table legal_document_versions/,
    );
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.alice }, (q) => q("update public.legal_document_versions set title = 'x'")),
      /permission denied for table legal_document_versions/,
    );
  });

  it("anonymous visitors can read the legal versions the sign-up gate needs", async () => {
    const rows = await asRole(client, { role: "anon" }, async (q) =>
      (await q("select document_type, status, is_current from public.legal_document_versions where is_current")).rows,
    );
    assert.deepEqual(rows.map((r) => [r.document_type, r.status]).sort(), [["privacy", "published"], ["terms", "published"]]);
  });
});
