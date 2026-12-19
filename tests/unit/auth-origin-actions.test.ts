import { afterEach, before, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
// Real origin policy module: keeps SiteOriginError class identity identical to the one the action checks.
import { SiteOriginError, buildAuthCallbackUrl } from "@/lib/auth/origin";
import { safeNextPath } from "@/lib/auth/redirect";

// Stubs for the modules the actions import. mock.module requires --experimental-test-module-mocks (see test:unit).
const PROD_ORIGIN = "https://tech-gaming-three.vercel.app";
const SITE_LINK_UNAVAILABLE = "Sign-in links are temporarily unavailable. Please try again later.";

type Call = { method: string; args: unknown[] };
let providerCalls: Call[] = [];
let redirects: string[] = [];
let originImpl: () => Promise<string>;

const fakeSupabase = {
  auth: {
    signUp: async (...args: unknown[]) => (providerCalls.push({ method: "signUp", args }), { data: {}, error: null }),
    signInWithOAuth: async (...args: unknown[]) => (
      providerCalls.push({ method: "signInWithOAuth", args }),
      { data: { url: "https://accounts.example.test/oauth" }, error: null }
    ),
    resetPasswordForEmail: async (...args: unknown[]) => (
      providerCalls.push({ method: "resetPasswordForEmail", args }),
      { error: null }
    ),
    resend: async (...args: unknown[]) => (providerCalls.push({ method: "resend", args }), { error: null }),
  },
};

let actions: typeof import("@/app/actions/auth");

before(async () => {
  assert.equal(typeof mock.module, "function", "mock.module requires --experimental-test-module-mocks");
  mock.module("server-only", { namedExports: {} });
  mock.module("next/navigation", { namedExports: { redirect: (url: string) => void redirects.push(url) } });
  mock.module("@/lib/supabase/server", { namedExports: { createSupabaseServerClient: async () => fakeSupabase } });
  mock.module("@/lib/account/legal", {
    namedExports: {
      getLegalReadiness: async () => ({ ready: true, termsVersion: "1", privacyVersion: "1" }),
    },
  });
  mock.module("@/lib/auth/site", {
    namedExports: {
      getSiteOrigin: () => originImpl(),
      buildAuthCallbackUrl,
      SiteOriginError,
      safeNextPath,
    },
  });
  actions = await import("@/app/actions/auth");
});

afterEach(() => {
  mock.restoreAll();
  providerCalls = [];
  redirects = [];
});

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const PREV = { status: "idle" } as const;

const signUpForm = () =>
  form({
    player_name: "Test Player",
    email: "player@example.com",
    password: "Sup3rSecret!pass",
    confirm_password: "Sup3rSecret!pass",
    date_of_birth: "2000-01-01",
    accept_terms: "on",
    acknowledge_privacy: "on",
    guardian_consent: "on",
  });

const actionsUnderTest: { name: string; provider: string; run: () => Promise<unknown> }[] = [
  { name: "signUpAction", provider: "signUp", run: () => actions.signUpAction(PREV as never, signUpForm()) },
  {
    name: "signInWithGoogleAction",
    provider: "signInWithOAuth",
    run: () => actions.signInWithGoogleAction(PREV as never, form({ next: "/dashboard" })),
  },
  {
    name: "forgotPasswordAction",
    provider: "resetPasswordForEmail",
    run: () => actions.forgotPasswordAction(PREV as never, form({ email: "player@example.com" })),
  },
  {
    name: "resendVerificationAction",
    provider: "resend",
    run: () => actions.resendVerificationAction(PREV as never, form({ email: "player@example.com" })),
  },
];

// Realistic messages from src/lib/auth/origin.ts. None of them should reach the user.
const POLICY_MESSAGES = [
  "SITE_URL is not set. Production requires SITE_URL=https://<your-domain>.",
  "SITE_URL must use https in production.",
  "SITE_URL points to a retired host. Set it to the current production domain.",
];

const CONFIG_LEAK = /SITE_URL|https?:|domain|not set|configur|retired|localhost/i;

describe("auth actions: SiteOriginError handling", () => {
  for (const action of actionsUnderTest) {
    describe(action.name, () => {
      for (const message of POLICY_MESSAGES) {
        it(`returns the generic error and never calls the provider (${message.slice(0, 24)}...)`, async () => {
          originImpl = async () => {
            throw new SiteOriginError(message);
          };
          const logs: unknown[][] = [];
          mock.method(console, "error", (...args: unknown[]) => void logs.push(args));

          const result = (await action.run()) as { status: string; message: string; values?: unknown };

          assert.equal(result.status, "error");
          assert.equal(result.message, SITE_LINK_UNAVAILABLE);
          assert.equal(result.values, undefined);
          assert.equal(providerCalls.length, 0, "no provider call when the origin is unavailable");
          assert.equal(redirects.length, 0);

          // Internal configuration details must not reach the user-facing result.
          assert.doesNotMatch(JSON.stringify(result), CONFIG_LEAK);

          // Only the fixed, non-secret policy message is logged, once, with a fixed prefix.
          assert.deepEqual(logs, [[`[auth] ${message}`]]);
        });
      }

      it("rethrows unexpected errors instead of showing the generic message", async () => {
        originImpl = async () => {
          throw new Error("socket hang up");
        };
        const logs: unknown[][] = [];
        mock.method(console, "error", (...args: unknown[]) => void logs.push(args));

        await assert.rejects(action.run(), /socket hang up/);
        assert.equal(providerCalls.length, 0);
        assert.equal(logs.length, 0, "unexpected errors are not treated as configuration errors");
      });

      it("still calls the provider with the origin-based redirect when the origin resolves", async () => {
        originImpl = async () => PROD_ORIGIN;

        const result = (await action.run()) as { status?: string; message?: string } | undefined;

        assert.equal(providerCalls.length, 1);
        assert.equal(providerCalls[0].method, action.provider);
        assert.notEqual(result?.message, SITE_LINK_UNAVAILABLE);
        const serialized = JSON.stringify(providerCalls[0].args);
        assert.ok(serialized.includes(PROD_ORIGIN), "redirect URL is built from the resolved origin");
      });
    });
  }
});
