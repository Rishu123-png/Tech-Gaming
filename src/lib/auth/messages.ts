/**
 * Maps internal error codes (database RAISE messages and Supabase Auth errors) to player-facing text.
 * Raw technical messages are never shown to players.
 */

const DB_MESSAGES: Record<string, string> = {
  PENDING_REQUEST_EXISTS: "You already have a UID change waiting for review.",
  // Neutral wording: does not say whether another account holds this UID or has requested it.
  UID_IN_USE: "That Free Fire UID cannot be used on this account. Check the number, or contact TECH GAMER support if you think it is yours.",
  UID_REQUEST_PENDING: "This Free Fire UID cannot be requested right now. Check the number, or contact TECH GAMER support if you think it is yours.",
  UID_ALREADY_SET: "Your Free Fire UID is already set. Request a change instead.",
  UID_NOT_SET: "Set your Free Fire UID before requesting a change.",
  UID_UNCHANGED: "That is already your current Free Fire UID.",
  INVALID_UID: "Free Fire UID must be 8 to 12 digits.",
  EMAIL_NOT_VERIFIED: "Verify your email address before making this change.",
  ONBOARDING_INCOMPLETE: "Finish setting up your account first.",
  ACCOUNT_NOT_ACTIVE: "This account cannot make changes right now. Contact TECH GAMER support.",
  FIELD_NOT_EDITABLE: "That detail cannot be changed from your account.",
  REASON_TOO_LONG: "Keep the reason under 500 characters.",
  INVALID_PLAYER_NAME: "Enter a valid player name.",
  INVALID_DATE_OF_BIRTH: "Enter a valid date of birth.",
  AGE_NOT_ELIGIBLE: "You must be old enough to create an account to continue.",
  GUARDIAN_CONSENT_REQUIRED: "A parent or guardian must agree before this account can be completed.",
  GUARDIAN_CONSENT_NOT_CONFIRMED: "Your parent or guardian needs to confirm the link we emailed them before you can finish setting up your account.",
  GUARDIAN_LINK_INVALID: "This link is invalid or has expired. Ask the player to contact TECH GAMER support.",
  GUARDIAN_REQUEST_PENDING: "We have already emailed your parent or guardian. Ask them to open the link.",
  GUARDIAN_RESEND_TOO_SOON: "Please wait 10 minutes before sending the guardian email again.",
  GUARDIAN_SEND_LIMIT: "This guardian request has been sent the maximum number of times. Contact TECH GAMER support for help.",
  GUARDIAN_ALREADY_CONFIRMED: "Your parent or guardian has already confirmed. You can finish setting up your account.",
  GUARDIAN_EMAIL_IS_APPLICANT: "Use your parent or guardian's own email address, not your own.",
  GUARDIAN_NOT_REQUIRED: "A parent or guardian is only needed for players under 18.",
  TERMS_VERSION_NOT_CURRENT: "Our Terms have changed since this page loaded. Refresh the page and try again.",
  PRIVACY_VERSION_NOT_CURRENT: "Our Privacy Policy has changed since this page loaded. Refresh the page and try again.",
  ONBOARDING_ALREADY_COMPLETE: "Your account is already set up.",
  NOT_AUTHENTICATED: "Your session has ended. Log in again to continue.",
};

/** Shown when sign-up or onboarding cannot proceed because the legal documents are not published. */
export const LEGAL_NOT_READY_MESSAGES = {
  "not-published": "Sign-up is paused until our Terms and Privacy Policy are published. Please check back soon.",
  unavailable: "We could not check our current Terms right now. Please try again shortly.",
} as const;

export function messageForDbError(message: string | undefined | null): string {
  if (message) {
    for (const [code, text] of Object.entries(DB_MESSAGES)) {
      if (message.includes(code)) return text;
    }
  }
  return "We could not save your changes. Please try again.";
}

/** Supabase Auth error messages, mapped without exposing account-existence details. */
export function messageForAuthError(message: string | undefined | null, code?: string | null): string {
  const m = (message ?? "").toLowerCase();
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || m.includes("rate limit") || m.includes("seconds")) {
    return "Please wait a moment before requesting another email.";
  }
  if (m.includes("invalid login credentials")) return "Email or password is incorrect.";
  if (m.includes("user already registered") || code === "user_already_exists") {
    return "An account already exists for this email. Log in or reset your password.";
  }
  if (m.includes("password should be at least") || m.includes("weak password")) {
    return "Choose a stronger password (at least 8 characters, with a letter and a number).";
  }
  if (m.includes("unsupported provider") || m.includes("provider is not enabled")) {
    return "Google sign-in is not enabled for this project yet.";
  }
  if (m.includes("expired") || (m.includes("invalid") && m.includes("token"))) {
    return "This link has expired or was already used. Request a new one.";
  }
  return "We could not complete that request. Please try again.";
}
