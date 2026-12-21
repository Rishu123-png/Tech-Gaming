/**
 * Maps every error code the Milestone 4 database functions raise to a safe, player-facing message.
 *
 * Rules:
 * - Never show the raw database message, SQL state, table names, UIDs, or account identifiers.
 * - Player ID errors are deliberately uniform: an unknown ID, an ineligible player, an existing member,
 *   and an already-invited player all get PLAYER_UNAVAILABLE. Do not add distinct messages for them.
 * - Any code not listed here maps to GENERIC_REGISTRATION_ERROR (see registrationErrorMessage).
 *
 * The database test in tests/db/milestone-4-security.test.ts fails if a migration raises a code
 * that is missing from this table.
 */

export const GENERIC_REGISTRATION_ERROR = "Something went wrong. Please try again.";

export const REGISTRATION_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  NOT_AUTHENTICATED: "Please sign in to continue.",
  ACCOUNT_NOT_ACTIVE: "Your account can't do this right now. Contact support if you think this is a mistake.",
  EMAIL_NOT_VERIFIED: "Verify your email address before you register or join a squad.",
  ONBOARDING_INCOMPLETE: "Finish setting up your profile before you register or join a squad.",
  PLAYER_NAME_REQUIRED: "Add your player name in your profile first.",
  IGN_REQUIRED: "Add your Free Fire in-game name in your profile first.",
  UID_REQUIRED: "Add your Free Fire UID in your profile first.",
  SOCIAL_HANDLE_REQUIRED: "Add an Instagram or Kick handle in your profile first.",
  PROFILE_NOT_FOUND: "We couldn't find your profile. Please sign in again.",

  SQUAD_NAME_INVALID: "Choose a squad name of 2 to 32 letters, numbers, spaces, dots, underscores or hyphens, starting and ending with a letter or number.",
  SQUAD_NAME_TAKEN: "That squad name is already taken. Try another.",
  TEAM_NOT_FOUND: "That squad isn't available to you.",
  TEAM_UNAVAILABLE: "This squad isn't accepting members right now.",
  SQUAD_FULL: "This squad is already full.",
  SQUAD_NOT_FULL: "A squad needs exactly four players to register.",
  SQUAD_INVITATION_LIMIT: "This squad already has the maximum number of pending invitations. Wait for a reply first.",
  INVITE_RATE_LIMITED: "You've sent too many invitations recently. Try again later.",
  PLAYER_LOOKUP_RATE_LIMITED: "You've looked up too many Player IDs recently. Try again later.",
  INTERNAL_ERROR: GENERIC_REGISTRATION_ERROR,

  PLAYER_UNAVAILABLE: "That Player ID can't be invited right now.",
  ALREADY_INVITED: "That Player ID can't be invited right now.",
  ALREADY_MEMBER: "That Player ID can't be invited right now.",
  INVITATION_NOT_FOUND: "This invitation is no longer available.",
  INVITATION_EXPIRED: "This invitation has expired. Ask the squad leader to send a new one.",
  INVITATION_ALREADY_ANSWERED: "This invitation has already been answered.",
  INVITATION_IMMUTABLE: GENERIC_REGISTRATION_ERROR,

  REGISTRATION_NOT_AVAILABLE: "Registration isn't open for this tournament.",
  REGISTRATION_CLOSED: "Registration for this tournament has closed.",
  ALREADY_REGISTERED: "This player is already registered for this tournament.",
  ROSTER_NOT_ELIGIBLE: "One or more squad members aren't eligible yet. Check each member's profile.",
  ROSTER_CONSENT_REQUIRED: "Every squad member must agree to this registration before the squad can enter.",
  REGISTRATION_NOT_FOUND: "That entry isn't available to you.",
  ALREADY_WITHDRAWN: "This entry has already been withdrawn.",
  WITHDRAWAL_CLOSED: "Withdrawal is closed for this tournament.",
  SQUAD_WITHDRAWAL_REQUIRES_CONSENT: "A squad entry is withdrawn only when all four members approve. Ask your squad leader to start a withdrawal request.",
  WITHDRAWAL_REQUEST_PENDING: "A withdrawal request for this squad is already waiting for member decisions.",
  WITHDRAWAL_REQUEST_NOT_FOUND: "This withdrawal request is not available to you.",
  WITHDRAWAL_REQUEST_EXPIRED: "This withdrawal request has expired. The squad leader can start a new one if the tournament is still open.",
  WITHDRAWAL_REQUEST_CLOSED: "This withdrawal request has already been decided.",
  WITHDRAWAL_ALREADY_DECIDED: "You have already answered this withdrawal request.",
  WITHDRAWAL_DECISION_REQUIRED: GENERIC_REGISTRATION_ERROR,
  WITHDRAWAL_REQUEST_FINAL: GENERIC_REGISTRATION_ERROR,
  WITHDRAWAL_REQUEST_IMMUTABLE: GENERIC_REGISTRATION_ERROR,
  WITHDRAWAL_REQUESTS_ARE_PERMANENT: GENERIC_REGISTRATION_ERROR,
  WITHDRAWAL_IS_FINAL: "A withdrawn entry can't be changed.",
  REGISTRATION_IMMUTABLE: GENERIC_REGISTRATION_ERROR,
  REGISTRATION_RECORDS_ARE_PERMANENT: GENERIC_REGISTRATION_ERROR,
  AUDIT_RECORDS_ARE_APPEND_ONLY: GENERIC_REGISTRATION_ERROR,
};

/** Returns the player-facing message for a database error code. Unknown codes get the generic message. */
export function registrationErrorMessage(code: string | null | undefined): string {
  if (!code) return GENERIC_REGISTRATION_ERROR;
  return Object.prototype.hasOwnProperty.call(REGISTRATION_ERROR_MESSAGES, code)
    ? REGISTRATION_ERROR_MESSAGES[code]
    : GENERIC_REGISTRATION_ERROR;
}
