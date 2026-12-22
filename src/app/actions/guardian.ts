"use server";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SupabaseNotConfiguredError } from "@/lib/supabase/env";
import type { FormState } from "@/lib/auth/form-state";

/**
 * A parent or guardian confirms the emailed link. The guardian is not signed in, so this uses the
 * anon-callable confirm_guardian_consent RPC, which accepts only a valid, unexpired, unused token.
 * Every failure returns the same message, so a link cannot be probed.
 */
const LINK_INVALID = "This link is invalid or has expired. Ask the player to contact TECH GAMER support.";
const CONFIRMED =
  "Thank you. You have confirmed consent for this player. They can finish setting up their account once they verify their email.";

export async function confirmGuardianAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const token = String(formData.get("token") ?? "");
  if (token.length < 40 || token.length > 100) return { status: "error", message: LINK_INVALID };

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch (err) {
    if (err instanceof SupabaseNotConfiguredError) {
      return { status: "error", message: "Account services are not connected yet. Please try again later." };
    }
    throw err;
  }

  const { error } = await supabase.rpc("confirm_guardian_consent", { p_token: token });
  if (error) return { status: "error", message: LINK_INVALID };
  return { status: "success", message: CONFIRMED };
}
