import type { MyRegistration, PublicTournament, SquadConsentStatus } from "./types";

/**
 * Pure presentation rules. They decide what the UI shows and never grant access: the database decides
 * every registration, withdrawal and invitation outcome. Times are compared on the client only to
 * label the state; the RPCs re-check the deadline on the database clock.
 */

export const SQUAD_SIZE = 4;
export const INVITATION_LIFETIME_DAYS = 7;

export type WindowState =
  | { kind: "open"; deadline: Date }
  | { kind: "closed"; reason: "deadline-passed" | "no-deadline" | "not-upcoming" }
  | { kind: "cancelled" };

/** Whether a tournament currently accepts registrations, as far as the UI can tell. */
export function registrationWindow(t: Pick<PublicTournament, "status" | "registration_deadline">, now: Date): WindowState {
  if (t.status === "cancelled") return { kind: "cancelled" };
  if (t.status !== "upcoming") return { kind: "closed", reason: "not-upcoming" };
  if (!t.registration_deadline) return { kind: "closed", reason: "no-deadline" };
  const deadline = new Date(t.registration_deadline);
  if (Number.isNaN(deadline.getTime()) || now.getTime() >= deadline.getTime()) {
    return { kind: "closed", reason: "deadline-passed" };
  }
  return { kind: "open", deadline };
}

export function formatLabel(format: "solo" | "squad"): "Solo" | "Squad" {
  return format === "solo" ? "Solo" : "Squad";
}

/** Slots are not stored in the database, so the UI never shows a number. */
export const SLOTS_NOT_PUBLISHED = "Not published yet";

/** Plain-language status for an entry. Unknown values are shown as-is, capitalised. */
export function entryStatusLabel(status: string): string {
  switch (status) {
    case "submitted":
      return "Submitted";
    case "withdrawn":
      return "Withdrawn";
    default:
      return status.charAt(0).toUpperCase() + status.slice(1);
  }
}

/** The player's own entry in a tournament, if any (solo or through a squad). */
export function entryFor(tournamentId: string, registrations: MyRegistration[]): MyRegistration | undefined {
  return registrations.find((r) => r.tournament_id === tournamentId && r.status !== "withdrawn");
}

export type RegisterAvailability =
  | { kind: "register-solo" }
  | { kind: "already-entered"; registration: MyRegistration }
  | { kind: "use-squad" }
  | { kind: "closed"; message: string };

/** What the solo dashboard shows for one tournament. */
export function soloAvailability(
  t: Pick<PublicTournament, "id" | "format" | "status" | "registration_deadline">,
  registrations: MyRegistration[],
  now: Date,
): RegisterAvailability {
  if (t.format === "squad") return { kind: "use-squad" };
  const existing = entryFor(t.id, registrations);
  if (existing) return { kind: "already-entered", registration: existing };
  const window = registrationWindow(t, now);
  if (window.kind === "open") return { kind: "register-solo" };
  return { kind: "closed", message: closedMessage(window) };
}

export function closedMessage(window: WindowState): string {
  if (window.kind === "cancelled") return "This tournament has been cancelled.";
  if (window.kind === "closed") {
    switch (window.reason) {
      case "deadline-passed":
        return "Registration for this tournament has closed.";
      case "no-deadline":
        return "Registration is not open for this tournament yet.";
      case "not-upcoming":
        return "Registration is closed because this tournament is no longer upcoming.";
    }
  }
  return "Registration is open.";
}

/** Whether all four roster members have consented, and how many are still missing. */
export function consentProgress(status: SquadConsentStatus): { ready: boolean; missing: number } {
  const consented = status.members.filter((m) => m.consented).length;
  const full = status.members.length === SQUAD_SIZE;
  return { ready: full && consented === SQUAD_SIZE, missing: Math.max(0, SQUAD_SIZE - consented) };
}

/** Invitations are valid for seven days. The database filters stale rows; this is for labels only. */
/** Returns null for an unreadable timestamp, so a bad value can never crash the page. */
export function invitationExpiry(createdAt: string | null | undefined): Date | null {
  if (!createdAt) return null;
  const created = new Date(createdAt).getTime();
  if (Number.isNaN(created)) return null;
  return new Date(created + INVITATION_LIFETIME_DAYS * 24 * 60 * 60 * 1000);
}

/** Unreadable dates count as stale, so an unknown invitation is never shown as live. */
export function isInvitationStale(createdAt: string | null | undefined, now: Date): boolean {
  const expiry = invitationExpiry(createdAt);
  return expiry === null || expiry.getTime() <= now.getTime();
}

/** Permanent-withdrawal wording, shown wherever withdrawal is offered. */
export const WITHDRAWAL_WARNING =
  "Withdrawal is permanent. Once withdrawn, you cannot enter this tournament again, and the entry cannot be restored.";

/** Squad entries leave only when all four members approve a withdrawal request. */
export const SQUAD_CONSENT_WITHDRAWAL =
  "A squad entry is withdrawn only when all four members approve. The squad leader starts the request, and any member can decline it. Withdrawal is permanent.";
