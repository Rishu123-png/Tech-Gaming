import "server-only";
import { headers } from "next/headers";
import { siteConfig } from "@/lib/site";

export { safeNextPath } from "./redirect";

/**
 * Public origin used in email and OAuth redirect URLs.
 * Production must set SITE_URL, which must also be on the Supabase redirect allowlist.
 * The request host is only trusted in development.
 */
export async function getSiteOrigin(): Promise<string> {
  const configured = process.env.SITE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (process.env.NODE_ENV === "production") return siteConfig.url;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "http";
  return host ? `${proto}://${host}` : "http://localhost:3000";
}
