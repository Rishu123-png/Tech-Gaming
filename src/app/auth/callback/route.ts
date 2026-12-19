import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { safeNextPath } from "@/lib/auth/redirect";
import { DEFAULT_SIGNED_IN_PATH } from "@/lib/account/policy";

const OTP_TYPES: EmailOtpType[] = ["signup", "email", "recovery", "invite", "magiclink", "email_change"];

/**
 * Completes email verification, password recovery and OAuth sign-in.
 * Supports the PKCE `code` flow and the `token_hash` email-link flow.
 * `next` is validated and always used as a same-site relative path (no open redirects).
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const next = safeNextPath(searchParams.get("next"), DEFAULT_SIGNED_IN_PATH);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  if (!isSupabaseConfigured()) redirect("/login?error=not_configured");

  const supabase = await createSupabaseServerClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) redirect("/login?error=link_invalid");
    redirect(next);
  }

  if (tokenHash && type && OTP_TYPES.includes(type)) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (error) redirect("/login?error=link_invalid");
    redirect(next);
  }

  redirect("/login?error=link_invalid");
}
