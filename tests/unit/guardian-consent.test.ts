import { before, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { messageForDbError } from "../../src/lib/auth/messages";

type Lib = typeof import("../../src/lib/guardian/consent");
let lib: Lib;

before(async () => {
  assert.equal(typeof mock.module, "function", "mock.module requires --experimental-test-module-mocks (see test:unit)");
  mock.module("server-only", { namedExports: {} });
  lib = await import("../../src/lib/guardian/consent");
});

const KEY = "re_unit_test_key_not_real";
/** Builds a partial environment for the library, which reads NodeJS.ProcessEnv. */
const env = (vars: Record<string, string>): NodeJS.ProcessEnv => vars as unknown as NodeJS.ProcessEnv;
const FROM = "TECH GAMER <consent@example.test>";
const ENV = env({ RESEND_API_KEY: KEY, GUARDIAN_EMAIL_FROM: FROM });
const INPUT = {
  to: "parent@example.test",
  applicantName: "Player One",
  siteOrigin: "https://tech-gaming-three.vercel.app",
  confirmUrl: "https://tech-gaming-three.vercel.app/guardian/confirm?token=TOKEN_VALUE_FOR_TEST_ONLY_000000000000",
};

describe("guardian tokens", () => {
  it("are 32 random bytes, base64url (43 characters), and differ between calls", () => {
    const a = lib.newGuardianToken();
    const b = lib.newGuardianToken();
    assert.match(a, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(a, b);
  });

  it("hash to SHA-256 hex, the form stored in guardian_consents.token_hash", () => {
    assert.equal(lib.guardianTokenHash("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    const token = lib.newGuardianToken();
    assert.equal(lib.guardianTokenHash(token), createHash("sha256").update(token, "utf8").digest("hex"));
    assert.match(lib.guardianTokenHash(token), /^[0-9a-f]{64}$/);
  });
});

describe("guardian mail configuration", () => {
  it("is missing unless both the API key and the sender are set", () => {
    assert.equal(lib.guardianMailConfig(env({})), null);
    assert.equal(lib.guardianMailConfig(env({ RESEND_API_KEY: KEY })), null);
    assert.equal(lib.guardianMailConfig(env({ GUARDIAN_EMAIL_FROM: FROM })), null);
    assert.equal(lib.guardianMailConfig(env({ RESEND_API_KEY: "  ", GUARDIAN_EMAIL_FROM: FROM })), null);
    assert.deepEqual(lib.guardianMailConfig(ENV), { apiKey: KEY, from: FROM });
  });

  it("sends nothing and reports not-configured when the configuration is missing", async () => {
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    const r = await lib.sendGuardianConsentEmail(INPUT, { env: env({}), fetchImpl });
    assert.deepEqual(r, { ok: false, reason: "not-configured" });
    assert.equal(called, false);
  });
});

describe("guardian email", () => {
  it("posts to Resend with the sender and recipient, and the body carries the link without the key", async () => {
    let url = "";
    let init: RequestInit | undefined;
    const fetchImpl = (async (u: string | URL | Request, i?: RequestInit) => {
      url = String(u);
      init = i;
      return new Response("{}", { status: 200 });
    }) as typeof fetch;

    const r = await lib.sendGuardianConsentEmail(INPUT, { env: ENV, fetchImpl });
    assert.deepEqual(r, { ok: true });
    assert.equal(url, "https://api.resend.com/emails");
    assert.equal(init?.method, "POST");
    assert.equal((init?.headers as Record<string, string>).Authorization, `Bearer ${KEY}`);

    const body = JSON.parse(String(init?.body)) as { from: string; to: string[]; subject: string; text: string };
    assert.equal(body.from, FROM);
    assert.deepEqual(body.to, [INPUT.to]);
    assert.match(body.subject, /TECH GAMER/);
    assert.ok(body.text.includes(INPUT.confirmUrl), "the confirmation link is in the email");
    assert.ok(body.text.includes(`${INPUT.siteOrigin}/terms`) && body.text.includes(`${INPUT.siteOrigin}/privacy`));
    assert.ok(body.text.includes("7 days"), "the lifetime is stated");
    assert.ok(!body.text.includes(KEY), "the API key is never in the message");
  });

  it("reports send-failed on a provider error, and on a network exception", async () => {
    const http500 = (async () => new Response("nope", { status: 500 })) as typeof fetch;
    assert.deepEqual(await lib.sendGuardianConsentEmail(INPUT, { env: ENV, fetchImpl: http500 }), { ok: false, reason: "send-failed" });

    const boom = (async () => {
      throw new Error("network down");
    }) as typeof fetch;
    assert.deepEqual(await lib.sendGuardianConsentEmail(INPUT, { env: ENV, fetchImpl: boom }), { ok: false, reason: "send-failed" });
  });
});

describe("player-facing guardian messages", () => {
  it("explain the not-yet-confirmed state and the invalid-link state without technical codes", () => {
    const pending = messageForDbError("GUARDIAN_CONSENT_NOT_CONFIRMED");
    assert.match(pending, /confirm the link we emailed/);
    assert.doesNotMatch(pending, /GUARDIAN_/);
    assert.match(messageForDbError("GUARDIAN_LINK_INVALID"), /invalid or has expired/);
  });
});
