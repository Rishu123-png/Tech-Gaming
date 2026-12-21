"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SupabaseNotConfiguredError } from "@/lib/supabase/env";
import { DEFAULT_SIGNED_IN_PATH } from "@/lib/account/policy";
import { getLegalReadiness } from "@/lib/account/legal";
import type { LegalReadiness } from "@/lib/account/legal-status";
import {
  fieldErrorsFrom,
  formValues,
  forgotPasswordSchema,
  loginSchema,
  onboardingSchema,
  resetPasswordSchema,
  signUpSchema,
  emailSchema,
} from "@/lib/account/validation";
import { buildAuthCallbackUrl, getSiteOrigin, SiteOriginError } from "@/lib/auth/site";
import { safeNextPath } from "@/lib/auth/redirect";
import { homePathForSignedInUser } from "@/lib/auth/home";
import { LEGAL_NOT_READY_MESSAGES, messageForAuthError, messageForDbError } from "@/lib/auth/messages";
import type { FormState } from "@/lib/auth/form-state";

const NOT_CONFIGURED: FormState = {
  status: "error",
  message: "Account services are not connected yet. The site owner needs to finish the Supabase setup.",
};

function errorState(message: string, values?: Record<string, string>): FormState {
  return { status: "error", message, values };
}

const SITE_LINK_UNAVAILABLE = "Sign-in links are temporarily unavailable. Please try again later.";

/**
 * Returns the public origin for auth links, or null when it is not configured.
 * A missing or invalid production SITE_URL fails closed. The user sees a generic message, and the server logs
 * only the fixed, non-secret policy message (never the configured value or environment details).
 */
async function siteOriginOrNull(): Promise<string | null> {
  try {
    return await getSiteOrigin();
  } catch (err) {
    if (err instanceof SiteOriginError) {
      console.error(`[auth] ${err.message}`);
      return null;
    }
    throw err;
  }
}

function legalNotReadyState(legal: Exclude<LegalReadiness, { ready: true }>): FormState {
  if (legal.reason === "not-configured") return NOT_CONFIGURED;
  return errorState(LEGAL_NOT_READY_MESSAGES[legal.reason]);
}

/** Keeps only the non-sensitive fields so they can be shown again after an error. */
function keepValues(values: Record<string, string>, sensitive: string[] = ["password", "confirm_password"]) {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) if (!sensitive.includes(k)) out[k] = v;
  return out;
}

export async function signUpAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = formValues(formData);
  const parsed = signUpSchema.safeParse(raw);
  if (!parsed.success) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error), values: keepValues(raw) };
  }
  const input = parsed.data;

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch (err) {
    if (err instanceof SupabaseNotConfiguredError) return NOT_CONFIGURED;
    throw err;
  }

  // Sign-up is blocked until the owner has published the Terms and Privacy Policy.
  const legal = await getLegalReadiness();
  if (!legal.ready) return legalNotReadyState(legal);

  const origin = await siteOriginOrNull();
  if (!origin) return errorState(SITE_LINK_UNAVAILABLE);
  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      emailRedirectTo: buildAuthCallbackUrl(origin, DEFAULT_SIGNED_IN_PATH),
      // Onboarding metadata. The database re-validates everything in handle_new_user → apply_onboarding.
      data: {
        tg_player_name: input.player_name,
        tg_date_of_birth: input.date_of_birth,
        tg_terms_version: legal.termsVersion,
        tg_privacy_version: legal.privacyVersion,
        tg_guardian_consent: input.guardian_consent,
      },
    },
  });

  if (error) {
    return errorState(messageForAuthError(error.message, error.code), keepValues(raw));
  }
  // Supabase returns a user with no identities when the email is already registered (no enumeration signal).
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return errorState("An account already exists for this email. Log in or reset your password.", keepValues(raw));
  }

  redirect(`/verify-email?email=${encodeURIComponent(input.email)}`);
}

export async function logInAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = formValues(formData);
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error), values: keepValues(raw) };
  }
  // An explicit, safe `next` wins. Otherwise the database role decides the dashboard (Phase 3).
  const requestedNext = raw.next ? safeNextPath(raw.next, "") : "";

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch (err) {
    if (err instanceof SupabaseNotConfiguredError) return NOT_CONFIGURED;
    throw err;
  }

  const { error } = await supabase.auth.signInWithPassword({ email: parsed.data.email, password: parsed.data.password });
  if (error) {
    if (error.message.toLowerCase().includes("email not confirmed")) {
      redirect(`/verify-email?email=${encodeURIComponent(parsed.data.email)}`);
    }
    return errorState(messageForAuthError(error.message, error.code), keepValues(raw));
  }
  redirect(requestedNext || (await homePathForSignedInUser(supabase)));
}

export async function signInWithGoogleAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const next = safeNextPath(formData.get("next")?.toString(), DEFAULT_SIGNED_IN_PATH);

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch (err) {
    if (err instanceof SupabaseNotConfiguredError) return NOT_CONFIGURED;
    throw err;
  }

  const origin = await siteOriginOrNull();
  if (!origin) return errorState(SITE_LINK_UNAVAILABLE);
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: buildAuthCallbackUrl(origin, next) },
  });
  if (error || !data.url) {
    return errorState(messageForAuthError(error?.message, error?.code));
  }
  redirect(data.url);
}

export async function forgotPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = formValues(formData);
  const parsed = forgotPasswordSchema.safeParse(raw);
  if (!parsed.success) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error), values: keepValues(raw) };
  }

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch (err) {
    if (err instanceof SupabaseNotConfiguredError) return NOT_CONFIGURED;
    throw err;
  }

  const origin = await siteOriginOrNull();
  if (!origin) return errorState(SITE_LINK_UNAVAILABLE);
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: buildAuthCallbackUrl(origin, "/reset-password"),
  });
  if (error && (error.code === "over_email_send_rate_limit" || error.message.toLowerCase().includes("seconds"))) {
    return errorState(messageForAuthError(error.message, error.code), keepValues(raw));
  }
  // Same response whether or not the account exists.
  return {
    status: "success",
    message: "If an account exists for that email, a reset link is on its way. Check your inbox and spam folder.",
  };
}

export async function resetPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = formValues(formData);
  const parsed = resetPasswordSchema.safeParse(raw);
  if (!parsed.success) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch (err) {
    if (err instanceof SupabaseNotConfiguredError) return NOT_CONFIGURED;
    throw err;
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return errorState("This reset link has expired or was already used. Request a new one.");
  }

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return errorState(messageForAuthError(error.message, error.code));

  return { status: "success", message: "Your password has been updated.", next: DEFAULT_SIGNED_IN_PATH };
}

export async function resendVerificationAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = emailSchema.safeParse(formData.get("email")?.toString() ?? "");
  if (!parsed.success) return errorState("Enter a valid email address.");

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch (err) {
    if (err instanceof SupabaseNotConfiguredError) return NOT_CONFIGURED;
    throw err;
  }

  const origin = await siteOriginOrNull();
  if (!origin) return errorState(SITE_LINK_UNAVAILABLE);
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: parsed.data,
    options: { emailRedirectTo: buildAuthCallbackUrl(origin, DEFAULT_SIGNED_IN_PATH) },
  });
  if (error) return errorState(messageForAuthError(error.message, error.code));
  return { status: "success", message: "A new verification email is on its way. Check your inbox and spam folder." };
}

export async function completeOnboardingAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = formValues(formData);
  const parsed = onboardingSchema.safeParse(raw);
  if (!parsed.success) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error), values: keepValues(raw) };
  }

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch (err) {
    if (err instanceof SupabaseNotConfiguredError) return NOT_CONFIGURED;
    throw err;
  }

  const legal = await getLegalReadiness();
  if (!legal.ready) return legalNotReadyState(legal);

  const { error } = await supabase.rpc("complete_my_onboarding", {
    p_player_name: parsed.data.player_name,
    p_date_of_birth: parsed.data.date_of_birth,
    p_terms_version: legal.termsVersion,
    p_privacy_version: legal.privacyVersion,
    p_guardian_consent: parsed.data.guardian_consent,
  });
  if (error) return errorState(messageForDbError(error.message), keepValues(raw));

  redirect(DEFAULT_SIGNED_IN_PATH);
}

export async function signOutAction(): Promise<void> {
  try {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
  } catch {
    // Not configured or already signed out: still send the player to the login page.
  }
  redirect("/login");
}
