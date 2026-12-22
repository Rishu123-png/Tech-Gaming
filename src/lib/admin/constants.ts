/**
 * Values the admin dashboard and the database agree on. Each list is copied from a real CHECK constraint
 * or RPC allow-list on staging (see docs/ADMIN_DASHBOARD.md). Change them only together with the database.
 */

export const TOURNAMENT_STATUSES = ["draft", "upcoming", "live", "completed", "cancelled"] as const;
export type TournamentStatus = (typeof TOURNAMENT_STATUSES)[number];

export const TOURNAMENT_FORMATS = ["solo", "squad"] as const;
export type TournamentFormat = (typeof TOURNAMENT_FORMATS)[number];

/** Every registration status the database stores (registrations_status_check). */
export const REGISTRATION_STATUSES = ["submitted", "confirmed", "rejected", "withdrawn"] as const;
export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number];

/**
 * Statuses that list_admin_registrations accepts as a filter today. It rejects every other value with
 * INVALID_STATUS, so the table only offers "withdrawn" as a filter. See the Milestone 5 gap list.
 */
export const RPC_REGISTRATION_STATUS_FILTERS = ["withdrawn"] as const;

/** Sort columns allowed on the tournament list (mapped to real columns, never raw SQL). */
export const TOURNAMENT_SORT_COLUMNS = ["created_at", "title", "starts_at", "registration_deadline", "status"] as const;
export type TournamentSortColumn = (typeof TOURNAMENT_SORT_COLUMNS)[number];

export const PAGE_SIZE = 25;
/** Hard cap on rows a single CSV export will produce. Beyond this the export is refused, not truncated. */
export const EXPORT_ROW_LIMIT = 5000;
/** The RPC's own per-call maximum. */
export const RPC_MAX_LIMIT = 100;
export const RPC_MAX_OFFSET = 1_000_000;

/** Tournament game and entry-fee values the database allows today (CHECK constraints). */
export const TOURNAMENT_GAME = "free_fire" as const;
export const TOURNAMENT_ENTRY_FEE_TYPE = "free" as const;

/** Display labels for stored values. Unknown or missing values show "Not recorded", never a guessed label. */
export const ENTRY_FEE_LABELS: Record<string, string> = { free: "Free" };
export const GAME_LABELS: Record<string, string> = { free_fire: "Free Fire" };

export function entryFeeLabel(value: string | null | undefined): string {
  return (value && ENTRY_FEE_LABELS[value]) || "Not recorded";
}

export function gameLabel(value: string | null | undefined): string {
  return (value && GAME_LABELS[value]) || "Not recorded";
}

/** Site timezone. Admin dates are entered and shown in IST, matching the player-facing pages. */
export const SITE_UTC_OFFSET = "+05:30";

export const TOURNAMENT_STATUS_LABELS: Record<TournamentStatus, string> = {
  draft: "Draft",
  upcoming: "Upcoming",
  live: "Live",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const REGISTRATION_STATUS_LABELS: Record<RegistrationStatus, string> = {
  submitted: "Submitted",
  confirmed: "Confirmed",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};
