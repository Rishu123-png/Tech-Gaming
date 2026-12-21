/**
 * Pure origin policy for email and OAuth redirect URLs. No Next.js or server-only imports, so it can be unit-tested.
 *
 * Production never falls back to a guessed host. A missing, empty, malformed or retired `SITE_URL` is a
 * configuration error: the caller fails closed instead of generating links to a host the project does not serve.
 */

/** Hosts that must never be used as the public origin. `tech-gamer.vercel.app` is not attached to the project. */
export const RETIRED_SITE_HOSTS: readonly string[] = ["tech-gamer.vercel.app"];

/** Error for origin configuration problems. Messages are safe to log: they never echo the configured value. */
export class SiteOriginError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SiteOriginError";
  }
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Parses `raw` into a canonical origin (`scheme://host[:port]`, no path, query, fragment or credentials).
 * Production requires HTTPS. Development and test allow HTTP only for loopback hosts.
 * Throws SiteOriginError for anything else.
 */
export function normalizeSiteOrigin(raw: string, production: boolean): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SiteOriginError("SITE_URL is not a valid absolute URL.");
  }

  if (RETIRED_SITE_HOSTS.includes(url.hostname)) {
    throw new SiteOriginError("SITE_URL points to a retired host. Set it to the current production domain.");
  }
  if (url.username || url.password) {
    throw new SiteOriginError("SITE_URL must not contain credentials.");
  }
  if (url.search || url.hash) {
    throw new SiteOriginError("SITE_URL must not contain a query string or fragment.");
  }
  if (url.pathname !== "/" && url.pathname !== "") {
    throw new SiteOriginError("SITE_URL must be an origin only, without a path.");
  }

  const isLocal = LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== "https:") {
    if (production || url.protocol !== "http:" || !isLocal) {
      throw new SiteOriginError("SITE_URL must use https in production.");
    }
  }

  return url.origin;
}

export type SiteOriginInput = {
  /** Raw `SITE_URL` value, if any. */
  siteUrl?: string | null;
  /** True when NODE_ENV is "production". */
  production: boolean;
  /**
   * Request origin derived from headers. Used only outside production, and only when `siteUrl` is unset.
   * In production it is ignored, so untrusted headers can never choose an authentication origin.
   */
  requestOrigin?: string | null;
};

/** Development/test local origin when nothing else is configured. */
export const DEV_FALLBACK_ORIGIN = "http://localhost:3000";

/**
 * Resolves the public origin for auth redirects.
 * - Production: `SITE_URL` is required and must be a valid HTTPS origin. Otherwise this throws.
 * - Other environments: a configured `SITE_URL` wins. Otherwise a valid request origin, then localhost.
 */
export function resolveSiteOrigin(input: SiteOriginInput): string {
  const configured = input.siteUrl?.trim();

  if (input.production) {
    if (!configured) {
      throw new SiteOriginError("SITE_URL is not set. Production requires SITE_URL=https://<your-domain>.");
    }
    return normalizeSiteOrigin(configured, true);
  }

  if (configured) return normalizeSiteOrigin(configured, false);

  if (input.requestOrigin) {
    try {
      return normalizeSiteOrigin(input.requestOrigin, false);
    } catch {
      // A malformed local Host header must not break development. Use the default instead.
    }
  }
  return DEV_FALLBACK_ORIGIN;
}

/** Builds the auth callback URL used by sign-up, OAuth, password reset and verification resend. */
export function buildAuthCallbackUrl(origin: string, next: string): string {
  return `${origin}/auth/callback?next=${encodeURIComponent(next)}`;
}
