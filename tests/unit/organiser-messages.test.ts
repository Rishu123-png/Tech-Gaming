import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { messageForOrganiserDbError } from "../../src/lib/admin/tournament-schema";

/** Milestone 5, Phase 3: a refused organiser write never reads as "administrator access" and leaks no detail. */
describe("organiser write messages", () => {
  it("a suspended or removed organiser is told their access is not active", () => {
    assert.match(messageForOrganiserDbError("ORGANISER_NOT_ACTIVE", "23514").message, /not active/);
  });

  it("another organiser's tournament (row-level security) is reported as not theirs, not as admin access", () => {
    const m = messageForOrganiserDbError('new row violates row-level security policy for table "tournaments"', "42501").message;
    assert.match(m, /only create or change tournaments that you organise/);
    assert.doesNotMatch(m, /administrator/i);
  });

  it("owner transfer is reserved for the Master Admin", () => {
    assert.match(messageForOrganiserDbError("TOURNAMENT_OWNER_LOCKED", "42501").message, /Only the Master Admin/);
  });

  it("unknown database text falls back to the generic message, without echoing the raw error", () => {
    const m = messageForOrganiserDbError("secret internal detail xyz", "XX000").message;
    assert.equal(m, "The tournament could not be saved. Check the fields and try again.");
  });

  it("slug and date problems still map to their fields", () => {
    assert.equal(messageForOrganiserDbError('duplicate key value violates unique constraint "tournaments_slug_key"', "23505").field, "slug");
  });
});
