import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  SLOTS_NOT_PUBLISHED,
  SQUAD_SIZE,
  closedMessage,
  consentProgress,
  entryStatusLabel,
  invitationExpiry,
  isInvitationStale,
  registrationWindow,
  soloAvailability,
} from "../../src/lib/registration/rules";
import type { MyRegistration, SquadConsentStatus } from "../../src/lib/registration/types";
import {
  fieldErrorsFrom,
  formFields,
  invitationDecisionSchema,
  inviteSchema,
  playerIdSchema,
  squadCreateSchema,
  squadNameSchema,
  withdrawSchema,
} from "../../src/lib/registration/schemas";
import { GENERIC_REGISTRATION_ERROR, REGISTRATION_ERROR_MESSAGES, registrationErrorMessage } from "../../src/lib/registration/errors";

const NOW = new Date("2026-12-18T10:00:00Z");
const FUTURE = "2026-12-25T10:00:00Z";
const PAST = "2026-12-01T10:00:00Z";
const T_ID = "11111111-1111-4111-8111-111111111111";
const TEAM_ID = "22222222-2222-4222-8222-222222222222";

const tournament = (over: Partial<{ id: string; format: "solo" | "squad"; status: "upcoming" | "live" | "completed" | "cancelled"; registration_deadline: string | null }> = {}) => ({
  id: T_ID,
  format: "solo" as const,
  status: "upcoming" as const,
  registration_deadline: FUTURE as string | null,
  ...over,
});

const reg = (over: Partial<MyRegistration> = {}): MyRegistration => ({
  id: "r1",
  tournament_id: T_ID,
  format: "solo",
  status: "submitted",
  created_at: "2026-12-10T00:00:00Z",
  tournament_title: "Title",
  registration_deadline: FUTURE,
  team_id: null,
  team_name: null,
  can_withdraw: true,
  roster: [],
  ...over,
});

describe("registration window (deadlines and status)", () => {
  it("is open for an upcoming tournament before its deadline", () => {
    assert.equal(registrationWindow(tournament(), NOW).kind, "open");
  });

  it("is closed at and after the deadline, not only after it", () => {
    assert.deepEqual(registrationWindow(tournament({ registration_deadline: NOW.toISOString() }), NOW), { kind: "closed", reason: "deadline-passed" });
    assert.deepEqual(registrationWindow(tournament({ registration_deadline: PAST }), NOW), { kind: "closed", reason: "deadline-passed" });
  });

  it("is closed when no deadline is set, because the database refuses registration without one", () => {
    assert.deepEqual(registrationWindow(tournament({ registration_deadline: null }), NOW), { kind: "closed", reason: "no-deadline" });
  });

  it("is closed for live or completed tournaments, and reports cancellation", () => {
    assert.deepEqual(registrationWindow(tournament({ status: "live" }), NOW), { kind: "closed", reason: "not-upcoming" });
    assert.deepEqual(registrationWindow(tournament({ status: "completed" }), NOW), { kind: "closed", reason: "not-upcoming" });
    assert.deepEqual(registrationWindow(tournament({ status: "cancelled" }), NOW), { kind: "cancelled" });
  });

  it("treats an unreadable deadline as closed rather than open", () => {
    assert.equal(registrationWindow(tournament({ registration_deadline: "not a date" }), NOW).kind, "closed");
  });

  it("gives each closed reason a clear player-facing message", () => {
    assert.equal(closedMessage({ kind: "cancelled" }), "This tournament has been cancelled.");
    assert.equal(closedMessage({ kind: "closed", reason: "deadline-passed" }), "Registration for this tournament has closed.");
    assert.match(closedMessage({ kind: "closed", reason: "no-deadline" }), /not open/);
  });
});

describe("solo availability", () => {
  it("offers registration when open and not yet entered", () => {
    assert.deepEqual(soloAvailability(tournament(), [], NOW), { kind: "register-solo" });
  });

  it("shows the existing entry instead of a second registration (duplicate prevention in the UI)", () => {
    const existing = reg();
    const result = soloAvailability(tournament(), [existing], NOW);
    assert.equal(result.kind, "already-entered");
    assert.equal((result as { registration: MyRegistration }).registration.id, "r1");
  });

  it("allows entry again only if the earlier entry was withdrawn, and the database still refuses that (see tests/db)", () => {
    // The UI treats a withdrawn entry as not active, so it shows the form. The DB refuses re-entry with ALREADY_REGISTERED.
    const result = soloAvailability(tournament(), [reg({ status: "withdrawn" })], NOW);
    assert.equal(result.kind, "register-solo");
  });

  it("closes for an expired deadline with the closed message", () => {
    const result = soloAvailability(tournament({ registration_deadline: PAST }), [], NOW);
    assert.equal(result.kind, "closed");
  });

  it("points squad tournaments at the squad flow", () => {
    assert.deepEqual(soloAvailability(tournament({ format: "squad" }), [], NOW), { kind: "use-squad" });
  });
});

describe("consent progress (squad registration gate)", () => {
  const status = (agreed: number): SquadConsentStatus => ({
    tournament_id: T_ID,
    team_id: TEAM_ID,
    team_name: "Alpha",
    is_leader: true,
    window_open: true,
    registered: false,
    members: Array.from({ length: SQUAD_SIZE }, (_, i) => ({
      public_id: `TG-00000${i}`,
      free_fire_ign: `P${i}`,
      role: i === 0 ? "leader" : "member",
      consented: i < agreed,
    })),
  });

  it("is ready only when all four members have agreed", () => {
    assert.deepEqual(consentProgress(status(4)), { ready: true, missing: 0 });
    assert.deepEqual(consentProgress(status(3)), { ready: false, missing: 1 });
    assert.deepEqual(consentProgress(status(0)), { ready: false, missing: 4 });
  });

  it("is not ready while the roster has fewer than four players", () => {
    const short = status(3);
    short.members = short.members.slice(0, 3);
    assert.equal(consentProgress(short).ready, false);
  });
});

describe("invitation lifetime", () => {
  it("expires seven days after creation, matching the database rule", () => {
    const created = "2026-12-10T10:00:00Z";
    assert.equal(invitationExpiry(created)?.toISOString(), "2026-12-17T10:00:00.000Z");
  });

  it("returns no expiry for a missing or unreadable timestamp, and treats it as stale", () => {
    assert.equal(invitationExpiry(undefined), null);
    assert.equal(invitationExpiry("not a date"), null);
    assert.equal(isInvitationStale(undefined, NOW), true);
    assert.equal(isInvitationStale("not a date", NOW), true);
  });

  it("is stale exactly at seven days and not before", () => {
    assert.equal(isInvitationStale("2026-12-11T10:00:01Z", NOW), false);
    assert.equal(isInvitationStale("2026-12-11T10:00:00Z", NOW), true);
  });
});

describe("display rules", () => {
  it("never invents a slot count", () => {
    assert.equal(SLOTS_NOT_PUBLISHED, "Not published yet");
  });

  it("labels statuses in plain language", () => {
    assert.equal(entryStatusLabel("submitted"), "Submitted");
    assert.equal(entryStatusLabel("withdrawn"), "Withdrawn");
  });
});

describe("input validation (server side, before any RPC)", () => {
  it("accepts 2 to 32 character squad names with the allowed characters", () => {
    for (const name of ["Al", "Tech Gamers", "Alpha_1.2-3", "x".repeat(32)]) {
      assert.equal(squadNameSchema.safeParse(name).success, true, name);
    }
  });

  it("rejects names that are too short, too long, or use other characters or edges", () => {
    for (const name of ["A", "x".repeat(33), "-bad", "bad-", " ", "emoji 🔥", "<script>"]) {
      assert.equal(squadNameSchema.safeParse(name).success, false, JSON.stringify(name));
    }
  });

  it("trims squad names before checking them", () => {
    const parsed = squadCreateSchema.parse({ name: "  Alpha  " });
    assert.equal(parsed.name, "Alpha");
  });

  it("normalises Player IDs and rejects anything but TG- plus six digits", () => {
    assert.equal(playerIdSchema.parse(" tg-123456 "), "TG-123456");
    for (const bad of ["TG-12345", "TG-1234567", "XX-123456", "TG-12345a", ""]) {
      assert.equal(playerIdSchema.safeParse(bad).success, false, bad);
    }
  });

  it("requires a valid UUID for tournament, team, registration and invitation identifiers", () => {
    assert.equal(inviteSchema.safeParse({ teamId: TEAM_ID, playerId: "TG-123456" }).success, true);
    assert.equal(inviteSchema.safeParse({ teamId: "not-a-uuid", playerId: "TG-123456" }).success, false);
    assert.equal(invitationDecisionSchema.safeParse({ invitationId: TEAM_ID, decision: "accept" }).success, true);
    assert.equal(invitationDecisionSchema.safeParse({ invitationId: TEAM_ID, decision: "maybe" }).success, false);
  });

  it("requires the explicit confirmation before a withdrawal is sent", () => {
    assert.equal(withdrawSchema.safeParse({ registrationId: T_ID, confirm: "yes" }).success, true);
    assert.equal(withdrawSchema.safeParse({ registrationId: T_ID }).success, false);
    assert.equal(withdrawSchema.safeParse({ registrationId: T_ID, confirm: "no" }).success, false);
  });

  it("reads plain text form fields and maps the first error per field", () => {
    const fd = new FormData();
    fd.set("name", "x");
    fd.set("other", "y");
    const parsed = squadNameSchema.safeParse(formFields(fd).name);
    assert.equal(parsed.success, false);
    const errors = fieldErrorsFrom(withdrawSchema.safeParse({ registrationId: "bad", confirm: "no" }).error!);
    assert.ok(errors.registrationId);
    assert.ok(errors.confirm);
  });
});

describe("error messages added for Round 13", () => {
  it("maps the consent refusal to a message that names no member", () => {
    assert.equal(registrationErrorMessage("ROSTER_CONSENT_REQUIRED"), REGISTRATION_ERROR_MESSAGES.ROSTER_CONSENT_REQUIRED);
    assert.notEqual(registrationErrorMessage("ROSTER_CONSENT_REQUIRED"), GENERIC_REGISTRATION_ERROR);
    assert.doesNotMatch(REGISTRATION_ERROR_MESSAGES.ROSTER_CONSENT_REQUIRED, /TG-|IGN|UID/);
  });

  it("keeps the roster-eligibility message free of any teammate detail", () => {
    assert.doesNotMatch(REGISTRATION_ERROR_MESSAGES.ROSTER_NOT_ELIGIBLE, /suspend|email|onboard|UID|IGN/i);
  });
});
