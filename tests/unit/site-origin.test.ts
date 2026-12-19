import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import {
  DEV_FALLBACK_ORIGIN,
  RETIRED_SITE_HOSTS,
  SiteOriginError,
  buildAuthCallbackUrl,
  normalizeSiteOrigin,
  resolveSiteOrigin,
} from "@/lib/auth/origin";
import { siteConfig } from "@/lib/site";
import { DEFAULT_SIGNED_IN_PATH } from "@/lib/account/policy";

const PROD_ORIGIN = "https://tech-gaming-three.vercel.app";
const RETIRED = "https://tech-gamer.vercel.app";

function throwsSiteOrigin(fn: () => unknown, pattern: RegExp) {
  assert.throws(fn, (err: unknown) => err instanceof SiteOriginError && pattern.test(err.message));
}

describe("production origin policy", () => {
  it("accepts a valid HTTPS SITE_URL", () => {
    assert.equal(resolveSiteOrigin({ siteUrl: PROD_ORIGIN, production: true }), PROD_ORIGIN);
  });

  it("normalizes a trailing slash and surrounding whitespace", () => {
    assert.equal(resolveSiteOrigin({ siteUrl: `  ${PROD_ORIGIN}/  `, production: true }), PROD_ORIGIN);
  });

  it("lowercases the host and drops a default port", () => {
    assert.equal(resolveSiteOrigin({ siteUrl: "https://TECH-GAMING-THREE.vercel.app:443", production: true }), PROD_ORIGIN);
  });

  it("fails closed when SITE_URL is missing (no fallback to the old host)", () => {
    throwsSiteOrigin(() => resolveSiteOrigin({ siteUrl: undefined, production: true }), /SITE_URL is not set/);
    throwsSiteOrigin(() => resolveSiteOrigin({ siteUrl: null, production: true }), /SITE_URL is not set/);
  });

  it("fails closed when SITE_URL is empty or whitespace", () => {
    throwsSiteOrigin(() => resolveSiteOrigin({ siteUrl: "", production: true }), /SITE_URL is not set/);
    throwsSiteOrigin(() => resolveSiteOrigin({ siteUrl: "   ", production: true }), /SITE_URL is not set/);
  });

  it("ignores untrusted request headers entirely", () => {
    throwsSiteOrigin(
      () => resolveSiteOrigin({ siteUrl: undefined, production: true, requestOrigin: "https://attacker.example" }),
      /SITE_URL is not set/,
    );
    assert.equal(
      resolveSiteOrigin({ siteUrl: PROD_ORIGIN, production: true, requestOrigin: "https://attacker.example" }),
      PROD_ORIGIN,
    );
  });

  it("rejects malformed SITE_URL values", () => {
    for (const bad of ["not a url", "tech-gaming-three.vercel.app", "https://", "://x"]) {
      throwsSiteOrigin(() => resolveSiteOrigin({ siteUrl: bad, production: true }), /not a valid absolute URL/);
    }
  });

  it("rejects HTTP in production, including localhost", () => {
    throwsSiteOrigin(() => resolveSiteOrigin({ siteUrl: "http://tech-gaming-three.vercel.app", production: true }), /must use https/);
    throwsSiteOrigin(() => resolveSiteOrigin({ siteUrl: "http://localhost:3000", production: true }), /must use https/);
  });

  it("rejects paths, query strings, fragments and credentials", () => {
    throwsSiteOrigin(() => normalizeSiteOrigin(`${PROD_ORIGIN}/app`, true), /origin only/);
    throwsSiteOrigin(() => normalizeSiteOrigin(`${PROD_ORIGIN}?next=/x`, true), /query string or fragment/);
    throwsSiteOrigin(() => normalizeSiteOrigin(`${PROD_ORIGIN}#x`, true), /query string or fragment/);
    throwsSiteOrigin(() => normalizeSiteOrigin("https://user:pw@tech-gaming-three.vercel.app", true), /credentials/);
  });

  it("rejects the retired host even when it is set explicitly", () => {
    assert.ok(RETIRED_SITE_HOSTS.includes("tech-gamer.vercel.app"));
    throwsSiteOrigin(() => resolveSiteOrigin({ siteUrl: RETIRED, production: true }), /retired host/);
    throwsSiteOrigin(() => resolveSiteOrigin({ siteUrl: RETIRED, production: false }), /retired host/);
  });

  it("never returns the retired host for any production input", () => {
    const inputs = [undefined, "", "  ", "bad", "http://localhost:3000", RETIRED, `${RETIRED}/`, PROD_ORIGIN];
    for (const siteUrl of inputs) {
      let result: string | null = null;
      try {
        result = resolveSiteOrigin({ siteUrl, production: true, requestOrigin: RETIRED });
      } catch (err) {
        assert.ok(err instanceof SiteOriginError, "only SiteOriginError may be thrown");
      }
      if (result !== null) assert.ok(!result.includes("tech-gamer.vercel.app"), `unexpected origin ${result}`);
    }
  });
});

describe("development and test origin behaviour", () => {
  it("uses a configured HTTP loopback SITE_URL", () => {
    assert.equal(resolveSiteOrigin({ siteUrl: "http://localhost:3100", production: false }), "http://localhost:3100");
    assert.equal(resolveSiteOrigin({ siteUrl: "http://127.0.0.1:3000/", production: false }), "http://127.0.0.1:3000");
  });

  it("rejects non-loopback HTTP even outside production", () => {
    throwsSiteOrigin(() => resolveSiteOrigin({ siteUrl: "http://example.com", production: false }), /must use https/);
  });

  it("uses the request origin when SITE_URL is unset", () => {
    assert.equal(
      resolveSiteOrigin({ siteUrl: undefined, production: false, requestOrigin: "http://localhost:3000" }),
      "http://localhost:3000",
    );
  });

  it("falls back to localhost when there is no SITE_URL and no usable request origin", () => {
    assert.equal(resolveSiteOrigin({ siteUrl: undefined, production: false, requestOrigin: null }), DEV_FALLBACK_ORIGIN);
    assert.equal(resolveSiteOrigin({ siteUrl: "", production: false, requestOrigin: "not a url" }), DEV_FALLBACK_ORIGIN);
  });

  it("a configured SITE_URL takes precedence over the request origin", () => {
    assert.equal(
      resolveSiteOrigin({ siteUrl: "http://localhost:3100", production: false, requestOrigin: "http://localhost:3000" }),
      "http://localhost:3100",
    );
  });
});

describe("auth redirect URLs", () => {
  it("verification-email redirect uses the resolved production origin", () => {
    const origin = resolveSiteOrigin({ siteUrl: PROD_ORIGIN, production: true });
    assert.equal(
      buildAuthCallbackUrl(origin, DEFAULT_SIGNED_IN_PATH),
      `${PROD_ORIGIN}/auth/callback?next=%2Fdashboard`,
    );
  });

  it("password-reset redirect uses the resolved production origin", () => {
    const origin = resolveSiteOrigin({ siteUrl: PROD_ORIGIN, production: true });
    assert.equal(buildAuthCallbackUrl(origin, "/reset-password"), `${PROD_ORIGIN}/auth/callback?next=%2Freset-password`);
  });

  it("missing production SITE_URL cannot produce a verification or reset link", () => {
    assert.throws(() => buildAuthCallbackUrl(resolveSiteOrigin({ siteUrl: undefined, production: true }), "/reset-password"), SiteOriginError);
    assert.throws(() => buildAuthCallbackUrl(resolveSiteOrigin({ siteUrl: "", production: true }), DEFAULT_SIGNED_IN_PATH), SiteOriginError);
  });

  it("callback next value is percent-encoded", () => {
    assert.equal(buildAuthCallbackUrl(PROD_ORIGIN, "/a b?x=1&y=2"), `${PROD_ORIGIN}/auth/callback?next=%2Fa%20b%3Fx%3D1%26y%3D2`);
  });
});

describe("metadata and source hygiene", () => {
  it("metadata base URL is the canonical production host", () => {
    assert.equal(siteConfig.url, PROD_ORIGIN);
    assert.equal(new URL(siteConfig.url).hostname, "tech-gaming-three.vercel.app");
    assert.equal(new URL(siteConfig.url).hostname === "tech-gamer.vercel.app", false);
  });

  it("the retired host appears in source only in the origin policy module", () => {
    const srcRoot = join(process.cwd(), "src");
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx|js|mjs|json|md)$/.test(name) && readFileSync(full, "utf8").includes("tech-gamer.vercel.app")) {
          hits.push(relative(process.cwd(), full));
        }
      }
    };
    walk(srcRoot);
    assert.deepEqual(hits, ["src/lib/auth/origin.ts"]);
  });
});
