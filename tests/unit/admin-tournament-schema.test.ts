import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isoToIstLocal, istLocalToIso, messageForTournamentDbError, tournamentFormSchema } from "../../src/lib/admin/tournament-schema";

const base = {
  title: "Summer Cup",
  slug: "summer-cup",
  format: "solo",
  status: "draft",
  starts_at: "",
  ends_at: "",
  registration_deadline: "",
};

function errorsFor(input: Record<string, string>) {
  const r = tournamentFormSchema.safeParse({ ...base, ...input });
  if (r.success) return {};
  const out: Record<string, string> = {};
  for (const issue of r.error.issues) out[String(issue.path[0])] ??= issue.message;
  return out;
}

describe("tournament form schema", () => {
  it("accepts a draft with no dates", () => {
    const r = tournamentFormSchema.safeParse(base);
    assert.equal(r.success, true);
  });

  it("converts IST local times to ISO timestamps with the IST offset", () => {
    const r = tournamentFormSchema.safeParse({ ...base, status: "upcoming", starts_at: "2027-01-10T18:30", registration_deadline: "2027-01-09T23:59" });
    assert.equal(r.success, true);
    if (r.success) {
      assert.equal(r.data.starts_at, "2027-01-10T18:30:00+05:30");
      assert.equal(r.data.registration_deadline, "2027-01-09T23:59:00+05:30");
      assert.equal(r.data.ends_at, null);
    }
  });

  it("requires a start date for upcoming and live tournaments", () => {
    assert.equal(errorsFor({ status: "upcoming" }).starts_at !== undefined, true);
    assert.equal(errorsFor({ status: "live" }).starts_at !== undefined, true);
    assert.equal(errorsFor({ status: "draft" }).starts_at, undefined);
  });

  it("rejects an end before the start, and a deadline after the start", () => {
    const e = errorsFor({ starts_at: "2027-01-10T18:00", ends_at: "2027-01-10T17:00" });
    assert.equal(e.ends_at, "The end must be after the start.");
    const d = errorsFor({ starts_at: "2027-01-10T18:00", registration_deadline: "2027-01-10T18:01" });
    assert.equal(d.registration_deadline, "Registration must close at or before the start.");
  });

  it("accepts an end equal to the start and a deadline equal to the start", () => {
    const r = tournamentFormSchema.safeParse({ ...base, starts_at: "2027-01-10T18:00", ends_at: "2027-01-10T18:00", registration_deadline: "2027-01-10T18:00" });
    assert.equal(r.success, true);
  });

  it("rejects impossible dates and malformed date text", () => {
    assert.equal(errorsFor({ starts_at: "2027-02-30T10:00" }).starts_at, "Enter a valid date and time.");
    assert.equal(errorsFor({ starts_at: "2027-01-10 10:00" }).starts_at, "Enter a valid date and time.");
    assert.equal(errorsFor({ starts_at: "2027-01-10T25:00" }).starts_at, "Enter a valid date and time.");
  });

  it("enforces the slug format from the database and lower-cases the input", () => {
    assert.equal(errorsFor({ slug: "Bad Slug!" }).slug !== undefined, true);
    assert.equal(errorsFor({ slug: "double--dash" }).slug !== undefined, true);
    assert.equal(errorsFor({ slug: "-leading" }).slug !== undefined, true);
    const r = tournamentFormSchema.safeParse({ ...base, slug: "Summer-Cup-2027" });
    assert.equal(r.success && r.data.slug, "summer-cup-2027");
  });

  it("enforces title length (3 to 120) and the format and status lists", () => {
    assert.equal(errorsFor({ title: "ab" }).title, "Title must be at least 3 characters.");
    assert.equal(errorsFor({ title: "x".repeat(121) }).title, "Title must be 120 characters or fewer.");
    assert.equal(errorsFor({ format: "league" }).format, "Choose Solo or Squad.");
    assert.equal(errorsFor({ status: "deleted" }).status, "Choose a valid status.");
  });

  it("round-trips stored instants to IST inputs and back", () => {
    assert.equal(isoToIstLocal("2027-01-10T12:30:00Z"), "2027-01-10T18:00");
    assert.equal(istLocalToIso("2027-01-10T18:00"), "2027-01-10T18:00:00+05:30");
    assert.equal(isoToIstLocal(null), "");
    assert.equal(istLocalToIso("2027-13-01T10:00"), null);
  });
});

describe("messageForTournamentDbError", () => {
  it("maps a duplicate slug to the slug field", () => {
    assert.deepEqual(messageForTournamentDbError('duplicate key value violates unique constraint "tournaments_slug_key"', "23505"), {
      field: "slug",
      message: "Another tournament already uses this slug.",
    });
  });

  it("maps permission errors to a sign-in message without the raw text", () => {
    const m = messageForTournamentDbError("new row violates row-level security policy", "42501");
    assert.equal(m.field, undefined);
    assert.match(m.message, /administrator access/);
    assert.doesNotMatch(m.message, /row-level/);
  });

  it("maps date-order and deadline check failures to their fields", () => {
    assert.equal(messageForTournamentDbError("violates check constraint tournaments_dates_order").field, "ends_at");
    assert.equal(messageForTournamentDbError("violates check constraint tournaments_deadline_before_start").field, "registration_deadline");
  });

  it("falls back to a generic message for anything unknown", () => {
    assert.deepEqual(messageForTournamentDbError("boom"), { message: "The tournament could not be saved. Check the fields and try again." });
  });
});
