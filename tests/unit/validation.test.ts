import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkDateOfBirth,
  fieldErrorsFrom,
  instagramSchema,
  kickSchema,
  onboardingSchema,
  passwordSchema,
  ignSchema,
  playerNameSchema,
  profileSchema,
  resetPasswordSchema,
  signUpSchema,
  uidSchema,
} from "@/lib/account/validation";
import { MIN_AGE_YEARS, GUARDIAN_CONSENT_AGE } from "@/lib/account/policy";
import { legalReadiness, type LegalVersionRow } from "@/lib/account/legal-status";
import { safeNextPath } from "@/lib/auth/redirect";
import { messageForAuthError, messageForDbError } from "@/lib/auth/messages";

const TODAY = new Date("2026-12-18T12:00:00Z");

function ok(schema: { safeParse: (v: unknown) => { success: boolean } }, value: unknown) {
  assert.equal(schema.safeParse(value).success, true, JSON.stringify(value));
}
function bad(schema: { safeParse: (v: unknown) => { success: boolean } }, value: unknown) {
  assert.equal(schema.safeParse(value).success, false, `expected rejection: ${JSON.stringify(value)}`);
}

const validSignUp = {
  player_name: "Rishu Gamer",
  email: "player@example.com",
  password: "Strong123",
  confirm_password: "Strong123",
  date_of_birth: "1999-04-12",
  accept_terms: "on",
  acknowledge_privacy: "on",
  guardian_consent: "",
};

describe("player identity fields", () => {
  it("accepts reasonable player names and rejects markup or edge spaces", () => {
    ok(playerNameSchema, "Rishu Gamer");
    ok(playerNameSchema, "  Ace_01  ");
    bad(playerNameSchema, "<script>");
    bad(playerNameSchema, "A");
    bad(playerNameSchema, "x".repeat(33));
    bad(playerNameSchema, "-leading");
  });

  it("applies the Free Fire IGN rules (2 to 20 characters)", () => {
    ok(ignSchema, "AceSniper");
    bad(ignSchema, "A");
    bad(ignSchema, "x".repeat(21));
    bad(ignSchema, "bad;name");
  });

  it("requires Free Fire UIDs of 8 to 12 digits", () => {
    ok(uidSchema, "123456789");
    ok(uidSchema, "123456789012");
    bad(uidSchema, "1234567");
    bad(uidSchema, "1234567890123");
    bad(uidSchema, "12ab5678");
    bad(uidSchema, "");
  });

  it("strips a leading @ from Instagram and allows blank Kick/Instagram", () => {
    const parsed = instagramSchema.parse("@_tech_gamer_01");
    assert.equal(parsed, "_tech_gamer_01");
    ok(instagramSchema, "");
    bad(instagramSchema, "has space");
    ok(kickSchema, "");
    ok(kickSchema, "tech-gaming01");
    bad(kickSchema, "ab");
  });

  it("validates the editable profile as a whole", () => {
    const result = profileSchema.safeParse({ player_name: "Ace", free_fire_ign: "AceSniper", instagram_username: "", kick_username: "" });
    assert.equal(result.success, true);
  });
});

describe("date of birth and age rules", () => {
  it("refuses under-13 applicants with a clear message", () => {
    const r = checkDateOfBirth("2014-01-01", TODAY);
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.message, /at least 13/);
  });

  it("accepts exactly 13 on the birthday and refuses the day before", () => {
    assert.equal(checkDateOfBirth("2013-12-18", TODAY).ok, true);
    assert.equal(checkDateOfBirth("2013-12-19", TODAY).ok, false);
  });

  it("rejects impossible dates, future dates and pre-1900 dates", () => {
    assert.equal(checkDateOfBirth("2000-02-30", TODAY).ok, false);
    assert.equal(checkDateOfBirth("2030-01-01", TODAY).ok, false);
    assert.equal(checkDateOfBirth("1850-01-01", TODAY).ok, false);
    assert.equal(checkDateOfBirth("not-a-date", TODAY).ok, false);
  });

  it("requires a guardian email and a guardian tick for under-18 sign-ups", () => {
    const minor = signUpSchema.safeParse({ ...validSignUp, date_of_birth: "2012-03-01", guardian_consent: "", guardian_email: "" });
    assert.equal(minor.success, false);
    assert.ok(fieldErrorsFrom(minor.error as never).guardian_consent);
    assert.ok(fieldErrorsFrom(minor.error as never).guardian_email);

    // The guardian must be someone else: the applicant's own address is refused.
    const self = signUpSchema.safeParse({ ...validSignUp, date_of_birth: "2012-03-01", guardian_consent: "on", guardian_email: validSignUp.email });
    assert.equal(self.success, false);
    assert.ok(fieldErrorsFrom(self.error as never).guardian_email);

    const malformed = signUpSchema.safeParse({ ...validSignUp, date_of_birth: "2012-03-01", guardian_consent: "on", guardian_email: "not-an-email" });
    assert.equal(malformed.success, false);

    const minorOk = signUpSchema.safeParse({ ...validSignUp, date_of_birth: "2012-03-01", guardian_consent: "on", guardian_email: "Parent@Example.com " });
    assert.equal(minorOk.success, true);
    if (minorOk.success) assert.equal(minorOk.data.guardian_email, "parent@example.com");

    const adult = signUpSchema.safeParse({ ...validSignUp, guardian_consent: "", guardian_email: "" });
    assert.equal(adult.success, true);
  });

  it("keeps the TypeScript thresholds in step with the database rules", () => {
    assert.equal(MIN_AGE_YEARS, 13);
    assert.equal(GUARDIAN_CONSENT_AGE, 18);
    const migration = readFileSync(join(process.cwd(), "supabase/migrations/20261221100823_functions_and_triggers.sql"), "utf8");
    assert.match(migration, /if v_age < 13 then/);
    assert.match(migration, /if v_age < 18 and not v_guardian then/);
  });
});

describe("sign-up and legal acceptance", () => {
  it("accepts a complete, valid sign-up", () => {
    ok(signUpSchema, validSignUp);
  });

  it("refuses sign-up without Terms acceptance or Privacy acknowledgement", () => {
    const noTerms = signUpSchema.safeParse({ ...validSignUp, accept_terms: "" });
    assert.equal(noTerms.success, false);
    assert.match(fieldErrorsFrom(noTerms.error as never).accept_terms, /Terms/);
    const noPrivacy = signUpSchema.safeParse({ ...validSignUp, acknowledge_privacy: undefined });
    assert.equal(noPrivacy.success, false);
    assert.match(fieldErrorsFrom(noPrivacy.error as never).acknowledge_privacy, /Privacy/);
  });

  it("requires matching passwords with a letter and a number", () => {
    const mismatch = signUpSchema.safeParse({ ...validSignUp, confirm_password: "Different1" });
    assert.equal(mismatch.success, false);
    bad(passwordSchema, "short1");
    bad(passwordSchema, "onlyletters");
    bad(passwordSchema, "12345678");
    ok(passwordSchema, "Strong123");
  });

  it("normalises the email address", () => {
    const r = signUpSchema.safeParse({ ...validSignUp, email: "  Player@Example.COM " });
    assert.equal(r.success, true);
    if (r.success) assert.equal(r.data.email, "player@example.com");
  });

  it("the draft legal placeholder is labelled DRAFT and is not current in the seed", () => {
    const seed = readFileSync(join(process.cwd(), "supabase/migrations/20261221100847_legal_draft_versions.sql"), "utf8");
    assert.match(seed, /DRAFT/);
    assert.match(seed, /'draft', false, null/);
  });
});

describe("password reset", () => {
  it("requires the two passwords to match", () => {
    bad(resetPasswordSchema, { password: "Strong123", confirm_password: "Strong124" });
    ok(resetPasswordSchema, { password: "Strong123", confirm_password: "Strong123" });
  });
});

describe("safe redirects", () => {
  it("keeps same-site paths", () => {
    assert.equal(safeNextPath("/dashboard/profile"), "/dashboard/profile");
    assert.equal(safeNextPath("/onboarding"), "/onboarding");
  });

  it("refuses external, protocol-relative and backslash targets", () => {
    assert.equal(safeNextPath("https://evil.example"), "/dashboard");
    assert.equal(safeNextPath("//evil.example"), "/dashboard");
    assert.equal(safeNextPath("/\\evil.example"), "/dashboard");
    assert.equal(safeNextPath("/ok\r\nLocation: x"), "/dashboard");
    assert.equal(safeNextPath(null, "/login"), "/login");
  });
});

describe("error messages", () => {
  it("maps database codes to player-facing text without leaking internals", () => {
    assert.match(messageForDbError("PENDING_REQUEST_EXISTS"), /waiting for review/);
    assert.match(messageForDbError('duplicate key value violates unique constraint "profiles_public_id_key"'), /could not save/i);
    assert.doesNotMatch(messageForDbError('permission denied for table profiles'), /permission denied/);
  });

  it("maps each UID error code to its own player-facing text", () => {
    assert.equal(
      messageForDbError("UID_IN_USE"),
      "That Free Fire UID cannot be used on this account. Check the number, or contact TECH GAMER support if you think it is yours.",
    );
    assert.equal(
      messageForDbError("UID_REQUEST_PENDING"),
      "This Free Fire UID cannot be requested right now. Check the number, or contact TECH GAMER support if you think it is yours.",
    );
    assert.equal(messageForDbError("PENDING_REQUEST_EXISTS"), "You already have a UID change waiting for review.");
  });

  it("matches the exact code: UID_REQUEST_PENDING is not mistaken for PENDING_REQUEST_EXISTS", () => {
    assert.notEqual(messageForDbError("UID_REQUEST_PENDING"), messageForDbError("PENDING_REQUEST_EXISTS"));
    assert.notEqual(messageForDbError("UID_IN_USE"), messageForDbError("UID_ALREADY_SET"));
  });

  it("UID messages do not reveal another player, account, UID digits or internal names", () => {
    for (const code of ["UID_IN_USE", "UID_REQUEST_PENDING", "PENDING_REQUEST_EXISTS"]) {
      const text = messageForDbError(code);
      assert.doesNotMatch(text, /\d/, `${code} must not echo digits`);
      assert.doesNotMatch(text, /another (player|account|user)|owner|user_id|profiles?_|constraint|uid_change_requests|\bTG-/i, code);
    }
  });

  it("falls back to a generic message for unknown or raw database errors, without leaking the raw text", () => {
    const generic = "We could not save your changes. Please try again.";
    const raw = [
      'duplicate key value violates unique constraint "profiles_free_fire_uid_unique"',
      'duplicate key value violates unique constraint "uid_change_requests_one_pending_per_uid"',
      "some unexpected failure in function request_free_fire_uid_change",
      "",
    ];
    for (const message of raw) {
      assert.equal(messageForDbError(message), generic, message);
    }
    assert.equal(messageForDbError(undefined), generic);
    assert.equal(messageForDbError(null), generic);
  });

  it("maps auth errors without confirming whether an account exists", () => {
    assert.equal(messageForAuthError("Invalid login credentials"), "Email or password is incorrect.");
    assert.match(messageForAuthError("User already registered"), /already exists/);
    assert.match(messageForAuthError("anything", "over_email_send_rate_limit"), /wait/);
  });
});

describe("legal readiness (sign-up gate)", () => {
  const row = (over: Partial<LegalVersionRow>): LegalVersionRow => ({
    document_type: "terms",
    version: "v1",
    title: "Terms",
    status: "published",
    is_current: true,
    ...over,
  });

  it("is NOT ready while only draft placeholders exist", () => {
    const r = legalReadiness([
      row({ status: "draft", is_current: false, title: "DRAFT — Terms" }),
      row({ document_type: "privacy", status: "draft", is_current: false, title: "DRAFT — Privacy" }),
    ]);
    assert.deepEqual(r, { ready: false, reason: "not-published" });
  });

  it("is NOT ready if a draft is marked current", () => {
    const r = legalReadiness([row({ status: "draft" }), row({ document_type: "privacy" })]);
    assert.deepEqual(r, { ready: false, reason: "not-published" });
  });

  it("is NOT ready if only one document is published", () => {
    assert.deepEqual(legalReadiness([row({})]), { ready: false, reason: "not-published" });
  });

  it("is NOT ready for a published version that is not current", () => {
    const r = legalReadiness([row({ is_current: false }), row({ document_type: "privacy", is_current: false })]);
    assert.deepEqual(r, { ready: false, reason: "not-published" });
  });

  it("is ready only when both current versions are published, and returns those versions", () => {
    const r = legalReadiness([
      row({ version: "terms-2027-01" }),
      row({ document_type: "privacy", version: "privacy-2027-01" }),
    ]);
    assert.deepEqual(r, { ready: true, termsVersion: "terms-2027-01", privacyVersion: "privacy-2027-01" });
  });

  it("a retired version is never treated as current", () => {
    const r = legalReadiness([row({ status: "retired" }), row({ document_type: "privacy" })]);
    assert.equal(r.ready, false);
  });
});

describe("onboarding guardian email", () => {
  const base = { player_name: "Young Player", date_of_birth: "2012-03-01", accept_terms: "on", acknowledge_privacy: "on", guardian_consent: "on" };
  it("accepts an empty guardian email (a request may already exist), and a valid one", () => {
    assert.equal(onboardingSchema.safeParse({ ...base, guardian_email: "" }).success, true);
    assert.equal(onboardingSchema.safeParse({ ...base, guardian_email: "Parent@Example.com" }).success, true);
  });
  it("refuses a malformed guardian email for an applicant under 18", () => {
    const r = onboardingSchema.safeParse({ ...base, guardian_email: "not-an-email" });
    assert.equal(r.success, false);
    assert.ok(fieldErrorsFrom(r.error as never).guardian_email);
  });
});
