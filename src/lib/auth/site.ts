import "server-only";
import { headers } from "next/headers";
import { resolveSiteOrigin } from "./origin";

export { safeNextPath } from "./redirect";
export { buildAuthCallbackUrl, SiteOriginError } from "./origin";

/**
 * Public origin used in email and OAuth redirect URLs. Policy lives in ./origin.ts.
 * Production must set SITE_URL (HTTPS origin, on the Supabase redirect allowlist) and fails closed without it.
 * The request host is read only in development and test, and only when SITE_URL is unset.
 */
export async function getSiteOrigin(): Promise<string> {
  const production = process.env.NODE_ENV === "production";
  const siteUrl = process.env.SITE_URL;

  let requestOrigin: string | null = null;
  if (!production && !siteUrl?.trim()) {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? "http";
    requestOrigin = host ? `${proto}://${host}` : null;
  }

  return resolveSiteOrigin({ siteUrl, production, requestOrigin });
}
