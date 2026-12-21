import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { inviteStatusResult } from "../../src/lib/registration/invite-status";
import { GENERIC_REGISTRATION_ERROR, registrationErrorMessage } from "../../src/lib/registration/errors";

describe("invite_to_squad status mapping (Round 21)", () => {
  it("OK is the only success, and carries the data through", () => {
    const data = { status: "OK", invitation_id: "00000000-0000-4000-8000-000000000001" };
    assert.deepEqual(inviteStatusResult(data), { ok: true, data });
  });

  it("every refusal code uses its registered player-facing message", () => {
    for (const code of ["PLAYER_UNAVAILABLE", "INVITE_RATE_LIMITED", "PLAYER_LOOKUP_RATE_LIMITED", "SQUAD_FULL", "TEAM_NOT_FOUND"]) {
      assert.deepEqual(inviteStatusResult({ status: code }), { ok: false, message: registrationErrorMessage(code) }, code);
    }
  });

  it("the unknown and ineligible refusal is one message, so no existence is revealed", () => {
    const a = inviteStatusResult({ status: "PLAYER_UNAVAILABLE" });
    const b = inviteStatusResult({ status: "ALREADY_INVITED" });
    assert.equal(a.ok, false);
    assert.equal(b.ok, false);
    assert.equal(a.message, b.message);
  });

  it("a missing, malformed or unknown status fails safely with the generic message", () => {
    for (const data of [null, undefined, {}, { status: 42 }, { status: "DROP TABLE" }, "OK"]) {
      assert.deepEqual(inviteStatusResult(data), { ok: false, message: GENERIC_REGISTRATION_ERROR }, JSON.stringify(data));
    }
  });

  it("a raw database message is never shown", () => {
    const result = inviteStatusResult({ status: "relation \"player_lookup_attempts\" does not exist" });
    assert.equal(result.ok, false);
    assert.equal(result.message, GENERIC_REGISTRATION_ERROR);
  });
});
