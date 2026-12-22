import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import { asRole, confirmGuardianAsAnon, createAuthUser, freshDatabase, guardianTokenHash, minorMeta, newGuardianToken, onboardingMeta, publishTestLegalVersions, TEST_LEGAL_VERSION } from "./harness";
import { expectFail } from "./milestone-4-helpers";

/**
 * Guardian email confirmation for applicants aged 13-17 (migration 20261222100000).
 * Local PostgreSQL only. Calls run as the real signed-out (anon) and signed-in (authenticated) roles.
 * These results do not describe hosted Supabase.
 */

let client: pg.Client;
const q = (sql: string, params?: unknown[]) => client.query(sql, params);

before(async () => {
  client = await freshDatabase({ database: "tech_gamer_guardian" });
  await publishTestLegalVersions(q);
});

after(async () => {
  await client?.end().catch(() => {});
});

const GUARDIAN = "parent.one@test.invalid";

/** Creates a signup for an applicant aged 13-17 and returns the user id and the token. */
async function minorSignup(tag: string, dob = "2011-06-15") {
  const token = newGuardianToken();
  const id = await createAuthUser(q, {
    email: `minor-${tag}@test.invalid`,
    meta: minorMeta(`Minor ${tag}`, dob, { email: GUARDIAN, token }),
  });
  return { id, token };
}

async function guardianRow(id: string) {
  const r = await q(
    "select token_hash, confirmed_at, expires_at, created_at, guardian_email from public.guardian_consents where profile_id = $1",
    [id],
  );
  return r.rows[0] as {
    token_hash: string;
    confirmed_at: Date | null;
    expires_at: Date;
    created_at: Date;
    guardian_email: string;
  } | undefined;
}

describe("signup of an applicant aged 13-17", () => {
  it("is refused when no guardian email and token hash are supplied, and creates no account", async () => {
    await expectFail(
      client.query("insert into auth.users (email, raw_user_meta_data) values ('nog@test.invalid', $1::jsonb)", [
        JSON.stringify(onboardingMeta("No Guardian", "2011-06-15", true)),
      ]),
      /GUARDIAN_CONSENT_REQUIRED/,
    );
    const r = await q("select count(*)::int as n from auth.users where email = 'nog@test.invalid'");
    assert.equal(r.rows[0].n, 0);
  });

  it("creates a pending guardian request and does not complete onboarding", async () => {
    const { id, token } = await minorSignup("pending");
    const profile = await q("select onboarding_completed_at from public.profiles where id = $1", [id]);
    assert.equal(profile.rows[0].onboarding_completed_at, null);

    const row = await guardianRow(id);
    assert.ok(row);
    assert.equal(row.confirmed_at, null);
    assert.equal(row.guardian_email, GUARDIAN);
    assert.equal(row.token_hash, guardianTokenHash(token), "only the SHA-256 of the token is stored");
    assert.notEqual(row.token_hash, token);
    const days = (row.expires_at.getTime() - row.created_at.getTime()) / 86_400_000;
    assert.ok(days > 6.9 && days < 7.1, `link lifetime should be 7 days, got ${days}`);
  });

  it("rejects a malformed guardian email at the database, so the signup aborts", async () => {
    await expectFail(
      client.query("insert into auth.users (email, raw_user_meta_data) values ('badg@test.invalid', $1::jsonb)", [
        JSON.stringify(minorMeta("Bad Guardian", "2011-06-15", { email: "not-an-email", token: newGuardianToken() })),
      ]),
      /guardian_consents_guardian_email_check|check constraint/,
    );
  });

  it("is still refused for an age under 13, even with guardian fields", async () => {
    await expectFail(
      client.query("insert into auth.users (email, raw_user_meta_data) values ('u13@test.invalid', $1::jsonb)", [
        JSON.stringify(minorMeta("Too Young", "2020-01-01", { email: GUARDIAN, token: newGuardianToken() })),
      ]),
      /AGE_NOT_ELIGIBLE/,
    );
    const r = await q("select count(*)::int as n from auth.users where email = 'u13@test.invalid'");
    assert.equal(r.rows[0].n, 0);
  });
});

describe("the under-18 gate", () => {
  it("the applicant's checkbox alone cannot complete onboarding", async () => {
    const { id } = await minorSignup("checkbox");
    await expectFail(
      q("select public.apply_onboarding($1, 'Minor checkbox', '2011-06-15', $2, $2, true)", [id, TEST_LEGAL_VERSION]),
      /GUARDIAN_CONSENT_NOT_CONFIRMED/,
    );
    const profile = await q("select onboarding_completed_at from public.profiles where id = $1", [id]);
    assert.equal(profile.rows[0].onboarding_completed_at, null);
  });

  it("a malformed, empty or unknown token is refused with one generic error and confirms nothing", async () => {
    const { id } = await minorSignup("badtoken");
    for (const bad of [null, "", "short", "x".repeat(101), newGuardianToken()]) {
      await expectFail(
        asRole(client, { role: "anon" }, (qq) => qq("select public.confirm_guardian_consent($1)", [bad])),
        /GUARDIAN_LINK_INVALID/,
      );
    }
    assert.equal((await guardianRow(id))?.confirmed_at, null);
  });

  it("a valid emailed token confirms once; reusing it is refused", async () => {
    const { id, token } = await minorSignup("once");
    await confirmGuardianAsAnon(client, token);
    assert.notEqual((await guardianRow(id))?.confirmed_at, null);

    await expectFail(
      asRole(client, { role: "anon" }, (qq) => qq("select public.confirm_guardian_consent($1)", [token])),
      /GUARDIAN_LINK_INVALID/,
    );
  });

  it("an expired link is refused and confirms nothing", async () => {
    const { id, token } = await minorSignup("expired");
    // Backdate the request as the owner. Triggers are bypassed only for this fixture step.
    await client.query("begin");
    await client.query("set local session_replication_role = replica");
    await client.query(
      "update public.guardian_consents set created_at = now() - interval '8 days', expires_at = now() - interval '1 minute' where profile_id = $1",
      [id],
    );
    await client.query("commit");

    await expectFail(
      asRole(client, { role: "anon" }, (qq) => qq("select public.confirm_guardian_consent($1)", [token])),
      /GUARDIAN_LINK_INVALID/,
    );
    assert.equal((await guardianRow(id))?.confirmed_at, null);
  });

  it("after the guardian confirms, onboarding completes and records the confirmation", async () => {
    const { id, token } = await minorSignup("done");
    await confirmGuardianAsAnon(client, token);
    await q("select public.apply_onboarding($1, 'Minor Done', '2011-06-15', $2, $2, false)", [id, TEST_LEGAL_VERSION]);

    const profile = await q("select onboarding_completed_at from public.profiles where id = $1", [id]);
    assert.notEqual(profile.rows[0].onboarding_completed_at, null);
    const acc = await q(
      "select document_type, guardian_consent_confirmed from public.terms_acceptances where user_id = $1 order by document_type",
      [id],
    );
    assert.equal(acc.rows.length, 2);
    assert.ok(acc.rows.every((r) => r.guardian_consent_confirmed === true));
  });

  it("an adult's onboarding is unaffected and records no guardian confirmation", async () => {
    const id = await createAuthUser(q, { email: "adult-g@test.invalid", meta: onboardingMeta("Adult G", "1995-01-01") });
    const acc = await q("select guardian_consent_confirmed from public.terms_acceptances where user_id = $1", [id]);
    assert.equal(acc.rows.length, 2);
    assert.ok(acc.rows.every((r) => r.guardian_consent_confirmed === false));
    assert.equal(await guardianRow(id), undefined);
  });
});

describe("guardian records are protected", () => {
  it("signed-out and signed-in clients cannot read, insert or change guardian records", async () => {
    const { id } = await minorSignup("rls");
    for (const role of ["anon", "authenticated"] as const) {
      await expectFail(
        asRole(client, { role, uid: id }, (qq) => qq("select token_hash from public.guardian_consents")),
        /permission denied/,
      );
      await expectFail(
        asRole(client, { role, uid: id }, (qq) =>
          qq("update public.guardian_consents set confirmed_at = now() where profile_id = $1", [id]),
        ),
        /permission denied/,
      );
      await expectFail(
        asRole(client, { role, uid: id }, (qq) =>
          qq("insert into public.guardian_consents (profile_id, guardian_email, token_hash, expires_at) values ($1, 'a@b.cd', $2, now() + interval '1 day')", [id, "0".repeat(64)]),
        ),
        /permission denied/,
      );
    }
  });

  it("the guard keeps identity fields fixed and a confirmation cannot be withdrawn", async () => {
    const { id, token } = await minorSignup("guard");
    await expectFail(
      q("update public.guardian_consents set guardian_email = 'other.parent@test.invalid' where profile_id = $1", [id]),
      /GUARDIAN_CONSENT_IMMUTABLE/,
    );
    await confirmGuardianAsAnon(client, token);
    await expectFail(
      q("update public.guardian_consents set confirmed_at = null where profile_id = $1", [id]),
      /GUARDIAN_CONSENT_IMMUTABLE/,
    );
  });

  it("the guardian functions are executable only as intended", async () => {
    const { rows } = await q(
      `select p.proname,
              has_function_privilege('anon', p.oid, 'execute') as anon_ok,
              has_function_privilege('authenticated', p.oid, 'execute') as auth_ok
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname in ('confirm_guardian_consent', 'prune_guardian_consents')`,
    );
    const byName = Object.fromEntries(rows.map((r) => [r.proname, r]));
    assert.equal(byName.confirm_guardian_consent.anon_ok, true);
    assert.equal(byName.confirm_guardian_consent.auth_ok, true);
    assert.equal(byName.prune_guardian_consents.anon_ok, false);
    assert.equal(byName.prune_guardian_consents.auth_ok, false);
  });

  it("retention removes only expired, unconfirmed requests and keeps confirmed records", async () => {
    const pending = await minorSignup("prune-pending");
    const confirmed = await minorSignup("prune-confirmed");
    await confirmGuardianAsAnon(client, confirmed.token);

    // A zero-age window: every expired, unconfirmed request is eligible. The fresh pending request is not expired.
    await client.query("begin");
    await client.query("set local session_replication_role = replica");
    await client.query(
      "update public.guardian_consents set created_at = now() - interval '8 days', expires_at = now() - interval '1 minute' where profile_id in ($1, $2)",
      [pending.id, confirmed.id],
    );
    await client.query("commit");

    await q("select public.prune_guardian_consents(interval '0 seconds')");
    assert.equal(await guardianRow(pending.id), undefined, "expired and unconfirmed: removed");
    assert.notEqual(await guardianRow(confirmed.id), undefined, "confirmed: kept as evidence");
  });
});

/** Runs SQL as a signed-in user and COMMITS (asRole rolls back, which would undo multi-step flows). */
async function asUserCommit(uid: string, sql: string, params: unknown[] = []) {
  await client.query("begin");
  try {
    await client.query("set local role authenticated");
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: "authenticated" })]);
    const r = await client.query(sql, params);
    await client.query("commit");
    return r;
  } catch (err) {
    await client.query("rollback");
    throw err;
  }
}

describe("guardian request for an existing applicant (Google sign-up or onboarding)", () => {
  it("a signed-in applicant without a guardian request sees status 'none'", async () => {
    const uid = await createAuthUser(q, { email: "g-none@test.invalid" });
    const r = await asUserCommit(uid, "select public.my_guardian_consent_status() as s");
    assert.equal(r.rows[0].s, "none");
  });

  it("an under-18 Google-style applicant can request a guardian, and onboarding completes only after confirmation", async () => {
    const uid = await createAuthUser(q, { email: "g-google-minor@test.invalid" });
    const token = newGuardianToken();
    await asUserCommit(uid, "select public.request_guardian_consent($1::date, $2, $3)", [
      "2011-06-15",
      "Parent.Google@Test.invalid",
      guardianTokenHash(token),
    ]);

    const pending = await asUserCommit(uid, "select public.my_guardian_consent_status() as s");
    assert.equal(pending.rows[0].s, "pending");
    const row = await guardianRow(uid);
    assert.equal(row?.guardian_email, "parent.google@test.invalid", "the guardian email is stored normalised");
    assert.ok(row && row.confirmed_at === null);

    // Before the guardian confirms, onboarding is refused even though the applicant ticks the box.
    await expectFail(
      asUserCommit(uid, "select public.complete_my_onboarding($1,$2::date,$3,$4,$5)", [
        "Minor Google", "2011-06-15", TEST_LEGAL_VERSION, TEST_LEGAL_VERSION, true,
      ]),
      /GUARDIAN_CONSENT_NOT_CONFIRMED/,
    );

    await confirmGuardianAsAnon(client, token);
    const confirmed = await asUserCommit(uid, "select public.my_guardian_consent_status() as s");
    assert.equal(confirmed.rows[0].s, "confirmed");
    await asUserCommit(uid, "select public.complete_my_onboarding($1,$2::date,$3,$4,$5)", [
      "Minor Google", "2011-06-15", TEST_LEGAL_VERSION, TEST_LEGAL_VERSION, false,
    ]);
    const p = await q("select onboarding_completed_at from public.profiles where id = $1", [uid]);
    assert.notEqual(p.rows[0].onboarding_completed_at, null);
  });

  it("refuses adults, under-13s, the applicant's own address, a second live request, and anonymous callers", async () => {
    const uid = await createAuthUser(q, { email: "g-refuse@test.invalid" });
    const call = (dob: string, email: string, tag: string) =>
      asUserCommit(uid, "select public.request_guardian_consent($1::date, $2, $3)", [dob, email, guardianTokenHash(tag)]);

    await expectFail(call("1990-01-01", "p@test.invalid", "a".repeat(43)), /GUARDIAN_NOT_REQUIRED/);
    await expectFail(call("2020-01-01", "p@test.invalid", "b".repeat(43)), /AGE_NOT_ELIGIBLE/);
    await expectFail(call("2011-06-15", "g-refuse@test.invalid", "c".repeat(43)), /GUARDIAN_EMAIL_IS_APPLICANT/);
    await call("2011-06-15", "parent@test.invalid", "d".repeat(43));
    // A second request inside the cooldown is refused, and sends no email (the app sends only after this succeeds).
    await expectFail(call("2011-06-15", "other@test.invalid", "e".repeat(43)), /GUARDIAN_RESEND_TOO_SOON/);

    await expectFail(
      asRole(client, { role: "anon" }, (qq) =>
        qq("select public.request_guardian_consent('2011-06-15', 'x@test.invalid', $1)", [guardianTokenHash("f".repeat(43))]),
      ),
      /permission denied/,
    );
    await expectFail(
      asRole(client, { role: "anon" }, (qq) => qq("select public.my_guardian_consent_status()")),
      /permission denied/,
    );
  });

  it("replaces an expired, unconfirmed request, and refuses to replace a confirmed one", async () => {
    const uid = await createAuthUser(q, { email: "g-expired-replace@test.invalid" });
    // Stale request left behind by an abandoned attempt (created 8 days ago, expired yesterday).
    await q(
      `insert into public.guardian_consents (profile_id, guardian_email, token_hash, created_at, expires_at)
       values ($1, 'old.parent@test.invalid', $2, now() - interval '8 days', now() - interval '1 day')`,
      [uid, guardianTokenHash("g".repeat(43))],
    );
    assert.equal((await asUserCommit(uid, "select public.my_guardian_consent_status() as s")).rows[0].s, "none");

    const newToken = newGuardianToken();
    await asUserCommit(uid, "select public.request_guardian_consent($1::date, $2, $3)", [
      "2011-06-15", "new.parent@test.invalid", guardianTokenHash(newToken),
    ]);
    const row = await guardianRow(uid);
    assert.equal(row?.guardian_email, "new.parent@test.invalid");
    assert.equal(row?.token_hash, guardianTokenHash(newToken));

    await confirmGuardianAsAnon(client, newToken);
    await expectFail(
      asUserCommit(uid, "select public.request_guardian_consent($1::date, $2, $3)", [
        "2011-06-15", "again@test.invalid", guardianTokenHash("h".repeat(43)),
      ]),
      /GUARDIAN_ALREADY_CONFIRMED/,
    );
  });
});


describe("guardian request recovery: correction, resend and limits", () => {
  /** Makes the cooldown pass without waiting (test database owner only). */
  async function passCooldown(uid: string) {
    await q("update public.guardian_consents set last_sent_at = now() - interval '11 minutes' where profile_id = $1", [uid]);
  }

  it("a mistyped guardian address is corrected after the cooldown; the old link stops working, the new one works once", async () => {
    const uid = await createAuthUser(q, { email: "g-correct@test.invalid" });
    const oldToken = newGuardianToken();
    await asUserCommit(uid, "select public.request_guardian_consent($1::date, $2, $3)", [
      "2011-06-15", "parnet@test.invalid", guardianTokenHash(oldToken),
    ]);
    await passCooldown(uid);
    const newToken = newGuardianToken();
    await asUserCommit(uid, "select public.request_guardian_consent($1::date, $2, $3)", [
      "2011-06-15", "parent@test.invalid", guardianTokenHash(newToken),
    ]);
    const row = await guardianRow(uid);
    assert.equal(row?.guardian_email, "parent@test.invalid");
    assert.equal((await q("select send_count from public.guardian_consents where profile_id = $1", [uid])).rows[0].send_count, 2);

    await expectFail(confirmGuardianAsAnon(client, oldToken), /GUARDIAN_LINK_INVALID/);
    await confirmGuardianAsAnon(client, newToken);
    assert.notEqual((await guardianRow(uid))?.confirmed_at, null);
  });

  it("resends are limited to five sends per request, and the sixth is refused", async () => {
    const uid = await createAuthUser(q, { email: "g-limit@test.invalid" });
    await asUserCommit(uid, "select public.request_guardian_consent($1::date, $2, $3)", [
      "2011-06-15", "p@test.invalid", guardianTokenHash("a".repeat(43)),
    ]);
    for (let i = 2; i <= 5; i++) {
      await passCooldown(uid);
      await asUserCommit(uid, "select public.request_guardian_consent($1::date, $2, $3)", [
        "2011-06-15", "p@test.invalid", guardianTokenHash(String(i).repeat(43)),
      ]);
    }
    await passCooldown(uid);
    await expectFail(
      asUserCommit(uid, "select public.request_guardian_consent($1::date, $2, $3)", [
        "2011-06-15", "p@test.invalid", guardianTokenHash("z".repeat(43)),
      ]),
      /GUARDIAN_SEND_LIMIT/,
    );
    assert.equal((await q("select send_count from public.guardian_consents where profile_id = $1", [uid])).rows[0].send_count, 5);
  });

  it("the applicant sees a masked address, the send count and when they can resend, never the token hash", async () => {
    const uid = await createAuthUser(q, { email: "g-info@test.invalid" });
    await asUserCommit(uid, "select public.request_guardian_consent($1::date, $2, $3)", [
      "2011-06-15", "guardian.name@test.invalid", guardianTokenHash("i".repeat(43)),
    ]);
    const r = await asUserCommit(uid, "select public.my_guardian_request_info() as info");
    const info = r.rows[0].info as Record<string, unknown>;
    assert.equal(info.status, "pending");
    assert.equal(info.masked_email, "g***@test.invalid");
    assert.equal(info.send_count, 1);
    assert.equal(info.max_sends, 5);
    assert.ok(!JSON.stringify(info).includes(guardianTokenHash("i".repeat(43))), "no token hash in the response");
    assert.ok(!JSON.stringify(info).includes("guardian.name"), "no full address in the response");
  });

  it("the info function reports none for an applicant with no request, and anonymous callers are refused", async () => {
    const uid = await createAuthUser(q, { email: "g-info-none@test.invalid" });
    const r = await asUserCommit(uid, "select public.my_guardian_request_info() as info");
    assert.deepEqual(r.rows[0].info, { status: "none" });
    await expectFail(
      asRole(client, { role: "anon" }, (qq) => qq("select public.my_guardian_request_info()")),
      /permission denied/,
    );
  });
});

describe("scheduled cleanup of unconfirmed guardian requests", () => {
  async function insertRow(tag: string, opts: { createdDaysAgo: number; expiresDaysAgo: number; confirmed: boolean }) {
    const uid = await createAuthUser(q, { email: `cleanup-${tag}@test.invalid` });
    await q(
      `insert into public.guardian_consents (profile_id, guardian_email, token_hash, created_at, expires_at, confirmed_at)
       values ($1, 'g@test.invalid', $2, now() - make_interval(days => $3), now() - make_interval(days => $4),
               case when $5::boolean then now() - make_interval(days => $3) else null end)`,
      [uid, guardianTokenHash(tag.padEnd(43, "x")), opts.createdDaysAgo, opts.expiresDaysAgo, opts.confirmed],
    );
    return uid;
  }

  it("removes only unconfirmed requests that expired more than 30 days ago", async () => {
    const stale = await insertRow("stale", { createdDaysAgo: 45, expiresDaysAgo: 38, confirmed: false });
    const recentExpired = await insertRow("recentexp", { createdDaysAgo: 12, expiresDaysAgo: 5, confirmed: false });
    const live = await insertRow("live", { createdDaysAgo: 1, expiresDaysAgo: -6, confirmed: false });
    const confirmedOld = await insertRow("confold", { createdDaysAgo: 400, expiresDaysAgo: 393, confirmed: true });

    const r = await q("select public.prune_guardian_consents() as n");
    assert.equal(r.rows[0].n, 1, "exactly one stale unconfirmed row is removed");
    const left = await q("select profile_id from public.guardian_consents where profile_id = any($1::uuid[]) order by profile_id", [[stale, recentExpired, live, confirmedOld]]);
    const ids = left.rows.map((x) => x.profile_id);
    assert.ok(!ids.includes(stale));
    assert.ok(ids.includes(recentExpired), "expired within 30 days is kept");
    assert.ok(ids.includes(live), "a live request is kept");
    assert.ok(ids.includes(confirmedOld), "a confirmed record is never removed by cleanup");
  });

  it("cleanup is not callable by signed-in or anonymous clients", async () => {
    await expectFail(asRole(client, { role: "anon" }, (qq) => qq("select public.prune_guardian_consents()")), /permission denied/);
    await expectFail(
      asRole(client, { role: "authenticated", uid: "00000000-0000-0000-0000-000000000001" }, (qq) => qq("select public.prune_guardian_consents()")),
      /permission denied/,
    );
  });
});
