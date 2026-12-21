import "server-only";
import { roleHomePath } from "@/lib/auth/roles";
import { DEFAULT_SIGNED_IN_PATH } from "@/lib/account/policy";
import type { createSupabaseServerClient } from "@/lib/supabase/server";

type SupabaseServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

/**
 * Where a just-signed-in account should land when no explicit `next` was requested (Phase 3).
 * It uses the SAME authenticated client that just signed in, so the session is known in this request without
 * depending on cookie propagation. The role is read from public.profiles (own row, RLS). The browser never supplies
 * it. Unverified and onboarding accounts go to the page that explains their state; the target layouts re-check.
 */
export async function homePathForSignedInUser(supabase: SupabaseServerClient): Promise<string> {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  const user = userData?.user;
  if (userError || !user) return DEFAULT_SIGNED_IN_PATH;
  if (!user.email_confirmed_at) return "/verify-email";

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, account_status, onboarding_completed_at")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError || !profile) return DEFAULT_SIGNED_IN_PATH;
  if (profile.account_status !== "active") return DEFAULT_SIGNED_IN_PATH;
  if (!profile.onboarding_completed_at) return "/onboarding";
  return roleHomePath(profile.role) ?? DEFAULT_SIGNED_IN_PATH;
}
