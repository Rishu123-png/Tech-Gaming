"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SupabaseNotConfiguredError } from "@/lib/supabase/env";
import { DEFAULT_SIGNED_IN_PATH, GUARDIAN_CONSENT_AGE } from "@/lib/account/policy";
import { checkDateOfBirth } from "@/lib/account/validation";
import { guardianMailConfig, guardianTokenHash, newGuardianToken, sendGuardianConsentEmail } from "@/lib/guardian/consent";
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
const GUARDIAN_MAIL_NOT_CONFIGURED =
  "Players under 18 cannot sign up yet, because the guardian confirmation email is not set up. Please try again later.";
const GUARDIAN_MAIL_FAILED = "We could not email your parent or guardian just now. Please try again shortly.";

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

  // Applicants under 18: email the guardian a one-time link BEFORE creating the account. If the email
  // cannot be sent, no account is created, so nobody holds an unreachable request. Only the token hash
  // goes to the database.
  const dob = checkDateOfBirth(input.date_of_birth);
  const guardianMeta: Record<string, string> = {};
  if (dob.ok && dob.age < GUARDIAN_CONSENT_AGE) {
    if (!guardianMailConfig()) return errorState(GUARDIAN_MAIL_NOT_CONFIGURED, keepValues(raw));
    const token = newGuardianToken();
    const sent = await sendGuardianConsentEmail(
      {
        to: input.guardian_email,
        applicantName: input.player_name,
        siteOrigin: origin,
        confirmUrl: `${origin}/guardian/confirm?token=${encodeURIComponent(token)}`,
      },
    );
    if (!sent.ok) return errorState(GUARDIAN_MAIL_FAILED, keepValues(raw));
    guardianMeta.tg_guardian_email = input.guardian_email;
    guardianMeta.tg_guardian_token_hash = guardianTokenHash(token);
  }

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
        ...guardianMeta,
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

  const dob = checkDateOfBirth(parsed.data.date_of_birth);
  if (dob.ok && dob.age < GUARDIAN_CONSENT_AGE) {
    // Under 18: the database refuses onboarding until a guardian has confirmed the emailed link.
    const { data: guardianStatus, error: statusError } = await supabase.rpc("my_guardian_consent_status");
    if (statusError) return errorState(messageForDbError(statusError.message), keepValues(raw));

    if (guardianStatus !== "confirmed") {
      // No confirmed guardian yet. A live request can be resent or corrected by entering the address again.
      // Without an address there is nothing to send, so say what is waiting.
      const guardian = emailSchema.safeParse(parsed.data.guardian_email);
      if (!guardian.success) {
        if (guardianStatus === "pending") {
          const { data: info } = await supabase.rpc("my_guardian_request_info");
          const masked = (info as { masked_email?: string } | null)?.masked_email;
          return errorState(
            masked
              ? `We have emailed ${masked}. Ask your parent or guardian to open the link. To correct the address or send it again, enter the address below.`
              : "We have already emailed your parent or guardian. Ask them to open the link.",
            keepValues(raw),
          );
        }
        return {
          status: "error",
          message: "Check the highlighted fields.",
          fieldErrors: { guardian_email: "Enter your parent or guardian's email address. We will ask them to confirm." },
          values: keepValues(raw),
        };
      }
      if (!guardianMailConfig()) return errorState(GUARDIAN_MAIL_NOT_CONFIGURED, keepValues(raw));
      const origin = await siteOriginOrNull();
      if (!origin) return errorState(SITE_LINK_UNAVAILABLE, keepValues(raw));

      // The database checks the cooldown and send limit FIRST, so a refused request sends no email.
      const token = newGuardianToken();
      const { error: requestError } = await supabase.rpc("request_guardian_consent", {
        p_date_of_birth: parsed.data.date_of_birth,
        p_guardian_email: guardian.data,
        p_token_hash: guardianTokenHash(token),
      });
      if (requestError) return errorState(messageForDbError(requestError.message), keepValues(raw));

      const sent = await sendGuardianConsentEmail({
        to: guardian.data,
        applicantName: parsed.data.player_name,
        siteOrigin: origin,
        confirmUrl: `${origin}/guardian/confirm?token=${encodeURIComponent(token)}`,
      });
      if (!sent.ok) return errorState(GUARDIAN_MAIL_FAILED, keepValues(raw));

      // Onboarding cannot finish until the guardian confirms, so say so now rather than retrying.
      return {
        status: "success",
        message: "We have emailed your parent or guardian. If you sent an earlier link, only the newest one works. Your account can be finished once they open it and confirm.",
      };
    }
  }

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
