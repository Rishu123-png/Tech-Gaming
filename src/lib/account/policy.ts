/**
 * Account policy constants shared by the UI and the server.
 * The database (migrations) is authoritative: these values must match it.
 *   - LEGAL_VERSION must match the `is_current` rows in legal_document_versions.
 *   - Age thresholds must match apply_onboarding().
 * DRAFT values: the owner must confirm the age rules and legal texts before launch.
 */
export const LEGAL_VERSION = "draft-2026-12";

export const MIN_AGE_YEARS = 13;
export const GUARDIAN_CONSENT_AGE = 18;

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;

export const DOB_EARLIEST_YEAR = 1900;

/** Route used after a verified email, OAuth sign-in or password reset. */
export const DEFAULT_SIGNED_IN_PATH = "/dashboard";
