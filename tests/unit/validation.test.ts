import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkDateOfBirth,
  fieldErrorsFrom,
  instagramSchema,
  kickSchema,
  passwordSchema,
  ignSchema,
  playerNameSchema,
  profileSchema,
  resetPasswordSchema,
  signUpSchema,
  uidSchema,
} from "@/lib/account/validation";
import { LEGAL_VERSION, MIN_AGE_YEARS, GUARDIAN_CONSENT_AGE } from "@/lib/account/policy";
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

  it("requires guardian consent for under-18 sign-ups", () => {
    const minor = signUpSchema.safeParse({ ...validSignUp, date_of_birth: "2012-03-01", guardian_consent: "" });
    assert.equal(minor.success, false);
    assert.ok(fieldErrorsFrom(minor.error as never).guardian_consent);
    const minorOk = signUpSchema.safeParse({ ...validSignUp, date_of_birth: "2012-03-01", guardian_consent: "on" });
    assert.equal(minorOk.success, true);
    const adult = signUpSchema.safeParse({ ...validSignUp, guardian_consent: "" });
    assert.equal(adult.success, true);
  });

  it("keeps the TypeScript thresholds in step with the database rules", () => {
    assert.equal(MIN_AGE_YEARS, 13);
    assert.equal(GUARDIAN_CONSENT_AGE, 18);
    const migration = readFileSync(join(process.cwd(), "supabase/migrations/20261218100100_functions_and_triggers.sql"), "utf8");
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

  it("ties the app to the current draft legal version", () => {
    assert.equal(LEGAL_VERSION, "draft-2026-12");
    const seed = readFileSync(join(process.cwd(), "supabase/migrations/20261218100300_legal_draft_versions.sql"), "utf8");
    assert.ok(seed.includes(`'${LEGAL_VERSION}'`));
    assert.match(seed, /DRAFT/);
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

  it("maps auth errors without confirming whether an account exists", () => {
    assert.equal(messageForAuthError("Invalid login credentials"), "Email or password is incorrect.");
    assert.match(messageForAuthError("User already registered"), /already exists/);
    assert.match(messageForAuthError("anything", "over_email_send_rate_limit"), /wait/);
  });
});
