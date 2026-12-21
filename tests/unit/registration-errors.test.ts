import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { GENERIC_REGISTRATION_ERROR, REGISTRATION_ERROR_MESSAGES, registrationErrorMessage } from "../../src/lib/registration/errors";

describe("registration error messages", () => {
  it("maps known codes to their safe message", () => {
    assert.equal(registrationErrorMessage("SQUAD_FULL"), "This squad is already full.");
  });

  it("maps unknown, empty and missing codes to the generic message", () => {
    assert.equal(registrationErrorMessage("SOMETHING_NEW"), GENERIC_REGISTRATION_ERROR);
    assert.equal(registrationErrorMessage(""), GENERIC_REGISTRATION_ERROR);
    assert.equal(registrationErrorMessage(null), GENERIC_REGISTRATION_ERROR);
    assert.equal(registrationErrorMessage(undefined), GENERIC_REGISTRATION_ERROR);
  });

  it("does not treat prototype keys as codes", () => {
    assert.equal(registrationErrorMessage("constructor"), GENERIC_REGISTRATION_ERROR);
    assert.equal(registrationErrorMessage("__proto__"), GENERIC_REGISTRATION_ERROR);
  });

  it("gives every Player ID refusal the same text (no existence leak)", () => {
    const uniform = ["PLAYER_UNAVAILABLE", "ALREADY_INVITED", "ALREADY_MEMBER"].map(registrationErrorMessage);
    assert.equal(new Set(uniform).size, 1);
  });

  it("never shows raw codes, UIDs or table names to players", () => {
    for (const [code, message] of Object.entries(REGISTRATION_ERROR_MESSAGES)) {
      assert.doesNotMatch(message, /[A-Z]{4,}_[A-Z_]+/, `${code} message must not contain a raw code`);
      assert.doesNotMatch(message, /\b(public|auth)\.|uuid|\bUID [0-9]/i, `${code} message must not leak internals`);
    }
  });
});
