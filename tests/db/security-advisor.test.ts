import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import { asRole, createAuthUser, freshDatabase, inRollback, onboardingMeta, publishTestLegalVersions } from "./harness";

/**
 * Regression tests for the Supabase security advisor remediation (migration 20261221100925).
 * Local PostgreSQL only. Client checks run as the real roles (anon / authenticated) inside
 * rolled-back transactions.
 */

let client: pg.Client;
const ids: Record<"alice" | "bob", string> = {} as never;

async function expectFail(p: Promise<unknown>, pattern: RegExp) {
  await assert.rejects(p, (err: Error) => {
    assert.match(err.message, pattern);
    return true;
  });
}

before(async () => {
  client = await freshDatabase();
  const q = (sql: string, params?: unknown[]) => client.query(sql, params);
  await publishTestLegalVersions(q);
  ids.alice = await createAuthUser(q, { email: "advisor-alice@test.invalid", meta: onboardingMeta("Advisor Alice", "1998-05-01") });
  ids.bob = await createAuthUser(q, { email: "advisor-bob@test.invalid", meta: onboardingMeta("Advisor Bob", "1999-02-10") });
  await q(`update public.profiles set free_fire_ign = 'AliceFF', free_fire_uid = '555111222' where id = $1`, [ids.alice]);
});

after(async () => {
  await client?.end();
});

describe("catalog: the public view is not SECURITY DEFINER", () => {
  it("every view in public is SECURITY INVOKER", async () => {
    const { rows } = await client.query<{ relname: string; reloptions: string[] | null }>(
      `select c.relname, c.reloptions
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'v'`,
    );
    assert.ok(rows.length >= 1);
    for (const r of rows) {
      assert.ok((r.reloptions ?? []).includes("security_invoker=true"), `${r.relname} is not security_invoker`);
    }
  });

  it("the public view reads only the directory, with the same three columns", async () => {
    const { rows } = await client.query<{ column_name: string }>(
      `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = 'public_player_profiles' order by column_name`,
    );
    assert.deepEqual(rows.map((r) => r.column_name), ["free_fire_ign", "player_name", "public_id"]);
  });
});

describe("catalog: SECURITY DEFINER is kept only where it is required", () => {
  it("the verification and admin helpers are SECURITY INVOKER", async () => {
    const { rows } = await client.query<{ proname: string; prosecdef: boolean }>(
      `select proname, prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and proname in ('is_admin', 'current_player_is_verified')`,
    );
    assert.equal(rows.length, 2);
    for (const r of rows) assert.equal(r.prosecdef, false, `${r.proname} must be SECURITY INVOKER`);
  });

  it("only the expected definer functions are executable by signed-in users", async () => {
    const { rows } = await client.query<{ sig: string }>(
      `select p.oid::regprocedure::text as sig
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prosecdef
          and has_function_privilege('authenticated', p.oid, 'execute')
        order by 1`,
    );
    // Milestone 5 adds list_admin_registrations and record_admin_audit_event (both SECURITY DEFINER, check is_admin() first) and current_user_is_active_admin (the profiles policy helper, 20261221113900). All use an empty search_path.
    // Milestone 4 adds nine client RPCs; Round 13 adds three consent RPCs; Round 14 adds three withdrawal-consent RPCs. Each checks auth.uid() itself and uses an empty search_path.
    // Phase 3 (roles and organisers) adds: current_organiser_id and list_active_organisers (reads only; no profile ids),
    // list_organiser_registrations (owner or Master Admin only), admin_assign_tournament_owner, and the Master Admin
    // functions admin_create_organiser, admin_set_organiser_status, admin_remove_organiser (each checks is_admin() first).
    // designate_master_admin is NOT here: it is owner-only and revoked from authenticated.
    const expected = [
      "admin_assign_tournament_owner(uuid,uuid)",
      "admin_create_organiser(uuid,text)",
      "admin_remove_organiser(uuid)",
      "admin_set_organiser_status(uuid,text)",
      "current_organiser_id()",
      "list_active_organisers()",
      "list_organiser_registrations(uuid,integer,integer)",
      "complete_my_onboarding(text,date,text,text,boolean)",
      "create_squad(text)",
      "current_user_is_active_admin()",
      "get_admin_dashboard_overview()",
      "get_my_registrations()",
      "get_my_squads()",
      "get_public_standings(uuid,text)",
      "get_squad_consent_status(uuid,uuid)",
      "grant_squad_registration_consent(uuid,uuid)",
      "invite_to_squad(uuid,text)",
      "list_admin_registrations(uuid,text,text,text,integer,integer)",
      "record_admin_audit_event(text,text,text,jsonb)",
      "list_my_squad_invitations()",
      "list_my_withdrawal_requests()",
      "register_solo(uuid)",
      "register_squad(uuid,uuid)",
      "request_squad_withdrawal(uuid)",
      "respond_to_withdrawal_request(uuid,boolean)",
      "request_free_fire_uid_change(text,text)",
      "respond_to_squad_invitation(uuid,boolean)",
      "revoke_squad_registration_consent(uuid,uuid)",
      "set_my_free_fire_uid(text)",
      "withdraw_registration(uuid)",
      // Guardian email confirmation (20261222120605): the emailed link is confirmed by a signed-out guardian.
      "confirm_guardian_consent(text)",
      // Signed-in applicants: read their own guardian status, and request a guardian for an existing (e.g. Google) applicant.
      "my_guardian_consent_status()",
      "my_guardian_request_info()",
      "request_guardian_consent(date,text,text)",
    ];
    assert.deepEqual(rows.map((r) => r.sig).sort(), expected.sort());
  });

  it("the only SECURITY DEFINER functions in public that anon may execute are the public standings read and the guardian link confirmation", async () => {
    // Round 21: get_public_standings is the single anonymous read. It returns only rank, name, matches, wins, kills
    // and points for completed matches. Any other anon-executable definer function fails this pin.
    const { rows } = await client.query<{ sig: string }>(
      `select p.oid::regprocedure::text as sig
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prosecdef
          and has_function_privilege('anon', p.oid, 'execute')`,
    );
    // Two anonymous definer functions are allowed: the public standings read, and the guardian link
    // confirmation, which takes a single-use token and nothing else (see 20261222120605).
    assert.deepEqual(rows.map((r) => r.sig).sort(), ["confirm_guardian_consent(text)", "get_public_standings(uuid,text)"]);
  });

  it("trigger functions are not callable through the API by any role, including service_role", async () => {
    const { rows } = await client.query<{ sig: string }>(
      `select p.oid::regprocedure::text as sig
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname in ('profiles_fill_email_verified', 'sync_profile_email_verified', 'sync_player_directory')
          and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
               or has_function_privilege('service_role', p.oid, 'execute'))`,
    );
    assert.deepEqual(rows.map((r) => r.sig), []);
  });

  it("anonymous callers cannot execute the player RPCs", async () => {
    await expectFail(
      asRole(client, { role: "anon" }, (q) => q("select public.set_my_free_fire_uid('999888777')")),
      /permission denied for function set_my_free_fire_uid/,
    );
    await expectFail(
      asRole(client, { role: "anon" }, (q) => q("select public.request_free_fire_uid_change('999888777', 'x')")),
      /permission denied for function request_free_fire_uid_change/,
    );
    await expectFail(
      asRole(client, { role: "anon" }, (q) => q("select public.is_admin()")),
      /permission denied for function is_admin/,
    );
  });

  it("a signed-in caller without a session user is refused by the RPCs (auth.uid() null)", async () => {
    await expectFail(
      asRole(client, { role: "authenticated" }, (q) => q("select public.set_my_free_fire_uid('999888777')")),
      /NOT_AUTHENTICATED/,
    );
  });
});

describe("public directory: anonymous reads with safe fields only", () => {
  it("anonymous visitors cannot read the directory view (H1: no anonymous Player ID enumeration)", async () => {
    await expectFail(
      asRole(client, { role: "anon" }, (q) => q("select * from public.public_player_profiles")),
      /permission denied/,
    );
  });

  it("anonymous visitors cannot read the directory's auth user id or any other column", async () => {
    await expectFail(
      asRole(client, { role: "anon" }, (q) => q("select id from public.player_directory")),
      /permission denied for table player_directory/,
    );
    await expectFail(
      asRole(client, { role: "anon" }, (q) => q("select updated_at from public.player_directory")),
      /permission denied for table player_directory/,
    );
  });

  it("anonymous visitors cannot write the directory or the view", async () => {
    await expectFail(
      asRole(client, { role: "anon" }, (q) => q("insert into public.public_player_profiles (public_id) values ('TG-000001')")),
      /permission denied/,
    );
  });

  it("a signed-in player cannot read another player's private columns through any path", async () => {
    const leaked = await asRole(client, { role: "authenticated", uid: ids.bob }, async (q) =>
      (await q("select date_of_birth, free_fire_uid from public.profiles where id = $1", [ids.alice])).rows,
    );
    assert.deepEqual(leaked, []);
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.bob }, (q) => q("select id from public.player_directory")),
      /permission denied for table player_directory/,
    );
  });
});

describe("directory is maintained from profile changes", () => {
  it("a suspended player leaves the directory, and returns when reactivated", async () => {
    await inRollback(client, async (q) => {
      await q("update public.profiles set account_status = 'suspended' where id = $1", [ids.bob]);
      let rows = await q("select 1 from public.player_directory where id = $1", [ids.bob]);
      assert.equal(rows.rowCount, 0);
      await q("update public.profiles set account_status = 'active' where id = $1", [ids.bob]);
      rows = await q("select 1 from public.player_directory where id = $1", [ids.bob]);
      assert.equal(rows.rowCount, 1);
    });
  });

  it("a player's public name change is reflected in the directory", async () => {
    await inRollback(client, async (q) => {
      await q("update public.profiles set player_name = 'Renamed Alice' where id = $1", [ids.alice]);
      const { rows } = await q("select player_name from public.public_player_profiles where public_id in (select public_id from public.profiles where id = $1)", [ids.alice]);
      assert.deepEqual(rows.map((r) => r.player_name), ["Renamed Alice"]);
    });
  });
});

describe("email verification mirror and UID ownership", () => {
  it("the verification timestamp is copied from auth.users to the profile", async () => {
    await inRollback(client, async (q) => {
      const { rows } = await q("select email_verified_at is not null as v from public.profiles where id = $1", [ids.alice]);
      assert.equal(rows[0].v, true);
      await q("update auth.users set email_confirmed_at = null where id = $1", [ids.alice]);
      const after = await q("select email_verified_at from public.profiles where id = $1", [ids.alice]);
      assert.equal(after.rows[0].email_verified_at, null);
    });
  });

  it("clients cannot write the verification mirror", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.alice }, (q) =>
        q("update public.profiles set email_verified_at = now() where id = auth.uid()"),
      ),
      /permission denied for table profiles/,
    );
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.alice }, (q) =>
        q("insert into public.profiles (id, public_id, email_verified_at) values (auth.uid(), 'TG-999999', now())"),
      ),
      /permission denied for table profiles/,
    );
  });

  it("an unverified player cannot set a UID, and becomes eligible once the email is confirmed", async () => {
    await inRollback(client, async (q) => {
      const unverified = await createAuthUser(q, {
        email: "advisor-unverified@test.invalid",
        verified: false,
        meta: onboardingMeta("Advisor Unverified", "2000-01-01"),
      });
      // Switch to the signed-in role inside this single transaction (asRole would roll the whole test back).
      const asPlayer = async (uid: string) => {
        await q("set local role authenticated");
        await q("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: "authenticated" })]);
      };
      await asPlayer(unverified);
      await q("savepoint unverified_attempt");
      await expectFail(q("select public.set_my_free_fire_uid('123123123')"), /EMAIL_NOT_VERIFIED/);
      await q("rollback to savepoint unverified_attempt");
      await q("reset role");
      await q("update auth.users set email_confirmed_at = now() where id = $1", [unverified]);
      await asPlayer(unverified);
      await q("select public.set_my_free_fire_uid('123123123')");
      await q("reset role");
      const { rows } = await q("select free_fire_uid from public.profiles where id = $1", [unverified]);
      assert.equal(rows[0].free_fire_uid, "123123123");
    });
  });

  it("a player cannot change a UID that is already set, directly or through the RPC", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.alice }, (q) => q("update public.profiles set free_fire_uid = '000000001' where id = auth.uid()")),
      /permission denied for table profiles/,
    );
    await expectFail(
      asRole(client, { role: "authenticated", uid: ids.alice }, (q) => q("select public.set_my_free_fire_uid('000000001')")),
      /UID_ALREADY_SET/,
    );
  });
});

describe("admin helper keeps its behaviour as SECURITY INVOKER", () => {
  it("is_admin is true only for an active admin, and false for a player", async () => {
    await inRollback(client, async (q) => {
      await q("select public.designate_master_admin($1)", [ids.bob]); // owner-only designation (Phase 3)
      const check = async (uid: string) => {
        await q("set local role authenticated");
        await q("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: "authenticated" })]);
        const v = (await q("select public.is_admin() as v")).rows[0].v;
        await q("reset role");
        return v;
      };
      assert.equal(await check(ids.bob), true);
      assert.equal(await check(ids.alice), false);
    });
  });
});
