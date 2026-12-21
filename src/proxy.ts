import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

/**
 * Request-level gate for account routes.
 *  - Refreshes the Supabase session cookies.
 *  - Sends signed-out visitors away from the dashboard and onboarding.
 * The dashboard and admin layouts perform the authoritative checks (verification, onboarding, status, role).
 */
const PROTECTED_PREFIXES = ["/dashboard", "/onboarding", "/admin", "/organiser"];
const AUTH_ONLY_PATHS = ["/login", "/signup"];

export async function proxy(request: NextRequest) {
  const { response, user, configured } = await updateSession(request);
  if (!configured) return response;

  const { pathname, search } = request.nextUrl;
  const isProtected = PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (!user && isProtected) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(`${pathname}${search}`)}`;
    return NextResponse.redirect(url);
  }

  if (user && AUTH_ONLY_PATHS.includes(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ["/dashboard/:path*", "/onboarding", "/admin/:path*", "/organiser/:path*", "/login", "/signup", "/auth/:path*", "/verify-email", "/reset-password"],
};
