import { z } from "zod";
import type { MemberDecision, WithdrawalRequest, WithdrawalRequestStatus } from "./types";

/**
 * Display logic for squad withdrawal consent. This file never decides whether an action is allowed.
 * The database decides (request_squad_withdrawal, respond_to_withdrawal_request), and it checks again
 * on every call. The helpers here only choose what to show, and they fail closed: when in doubt, no
 * button is shown. The file has no server-only imports, so the same code runs in tests and in the page.
 */

/** Shown as a preview only. The database sets the real expiry when the leader submits the request. */
export const WITHDRAWAL_PREVIEW_HOURS = 72;

/**
 * Parses the list_my_withdrawal_requests() jsonb result. Anything malformed becomes `ok: false`, which the
 * page shows as an error state rather than guessing.
 */
const decisionRow = z.object({
  public_id: z.string().min(1),
  decision: z.enum(["approve", "decline"]).nullable(),
});

const requestRow = z.object({
  request_id: z.string().min(1),
  registration_id: z.string().min(1),
  tournament_id: z.string().min(1),
  team_id: z.string().min(1),
  team_name: z.string().nullable(),
  tournament_title: z.string(),
  status: z.enum(["pending", "completed", "cancelled", "expired"]),
  created_at: z.string(),
  expires_at: z.string(),
  is_leader: z.boolean(),
  // The database may return null for can_respond when a deadline is missing. Null means "no".
  can_respond: z.boolean().nullish().transform((v) => v === true),
  decisions: z.array(decisionRow),
});

export type ParsedRequests = { ok: true; data: WithdrawalRequest[] } | { ok: false };

export function parseWithdrawalRequests(raw: unknown): ParsedRequests {
  if (raw === null || raw === undefined) return { ok: true, data: [] };
  const parsed = z.array(requestRow).safeParse(raw);
  if (!parsed.success) return { ok: false };
  return { ok: true, data: parsed.data as WithdrawalRequest[] };
}

/** Preview of the expiry the leader will be given: 72 hours from now, or the registration deadline if sooner. */
export function expiryPreview(registrationDeadline: string | null, now: Date): Date | null {
  if (!registrationDeadline) return null;
  const deadline = new Date(registrationDeadline).getTime();
  if (Number.isNaN(deadline)) return null;
  const cap = now.getTime() + WITHDRAWAL_PREVIEW_HOURS * 60 * 60 * 1000;
  return new Date(Math.min(cap, deadline));
}

/**
 * The state to show for a request. A pending request past its expiry shows as expired, even before the
 * database closes it (the database closes it on the next request or decision).
 */
export function displayStatus(request: WithdrawalRequest, now: Date): WithdrawalRequestStatus {
  if (request.status === "pending" && new Date(request.expires_at).getTime() <= now.getTime()) return "expired";
  return request.status;
}

export interface DecisionCounts {
  approved: number;
  declined: number;
  awaiting: number;
  total: number;
}

export function decisionCounts(request: WithdrawalRequest): DecisionCounts {
  const approved = request.decisions.filter((d) => d.decision === "approve").length;
  const declined = request.decisions.filter((d) => d.decision === "decline").length;
  const total = request.decisions.length;
  return { approved, declined, awaiting: total - approved - declined, total };
}

/** The caller's own decision on this request, or null if they have not answered (or are not listed). */
export function callerDecision(request: WithdrawalRequest, callerPublicId: string | null): MemberDecision {
  if (!callerPublicId) return null;
  return request.decisions.find((d) => d.public_id === callerPublicId)?.decision ?? null;
}

/**
 * Whether to show Approve and Decline for this caller. Requires all of: the database said can_respond,
 * the request still reads as pending, and the caller has not answered yet. Every check is repeated by the DB.
 */
export function showDecisionButtons(request: WithdrawalRequest, now: Date, callerPublicId: string | null): boolean {
  // Fail closed: without the caller's own Player ID the page cannot tell whether they are listed, so no buttons.
  if (!callerPublicId) return false;
  const listed = request.decisions.some((d) => d.public_id === callerPublicId);
  return (
    request.can_respond &&
    listed &&
    displayStatus(request, now) === "pending" &&
    callerDecision(request, callerPublicId) === null
  );
}

/** Whether any request for this entry is still open (pending and not past its expiry). */
export function hasOpenRequest(requests: WithdrawalRequest[], now: Date): boolean {
  return requests.some((r) => displayStatus(r, now) === "pending");
}

export type StartBlock = "not-leader" | "withdrawn" | "closed" | "open-request";

/**
 * Whether the leader should be offered "Start withdrawal request". This is a visibility rule only:
 * request_squad_withdrawal decides for real and returns a clear error if the answer is no.
 */
export function startBlock(input: {
  isLeader: boolean;
  entryStatus: string;
  tournamentStatus: string;
  registrationDeadline: string | null;
  requests: WithdrawalRequest[];
  now: Date;
}): StartBlock | null {
  if (!input.isLeader) return "not-leader";
  if (input.entryStatus !== "submitted") return "withdrawn";
  const deadline = input.registrationDeadline ? new Date(input.registrationDeadline).getTime() : NaN;
  const open = input.tournamentStatus === "upcoming" && !Number.isNaN(deadline) && input.now.getTime() < deadline;
  if (!open) return "closed";
  if (hasOpenRequest(input.requests, input.now)) return "open-request";
  return null;
}

export const START_BLOCK_MESSAGE: Record<StartBlock, string> = {
  "not-leader": "Only the squad leader can start a withdrawal request. All four members must then approve it.",
  withdrawn: "This squad entry has been withdrawn. Withdrawal is permanent, and the entry cannot be restored.",
  closed: "Withdrawal requests are closed because the registration deadline has passed or the tournament is no longer upcoming.",
  "open-request": "A withdrawal request for this squad is already waiting for member decisions.",
};

export const STATUS_COPY: Record<WithdrawalRequestStatus, { label: string }> = {
  pending: { label: "Pending" },
  completed: { label: "Completed" },
  cancelled: { label: "Cancelled" },
  expired: { label: "Expired" },
};

export const DECISION_COPY: Record<"approved" | "declined" | "awaiting", string> = {
  approved: "Approved",
  declined: "Declined",
  awaiting: "Awaiting decision",
};

export function decisionState(decision: MemberDecision): "approved" | "declined" | "awaiting" {
  if (decision === "approve") return "approved";
  if (decision === "decline") return "declined";
  return "awaiting";
}

/** Plain-language summary of where the request stands, for the request card. */
export function requestSummary(request: WithdrawalRequest, now: Date): string {
  const status = displayStatus(request, now);
  const c = decisionCounts(request);
  switch (status) {
    case "pending":
      return `${c.approved} of ${c.total} members have approved. All ${c.total} must approve before the entry is withdrawn. One decline cancels the request.`;
    case "completed":
      return "All four members approved. The squad entry is withdrawn. Withdrawal is permanent, and the entry cannot be restored.";
    case "cancelled":
      return "A member declined, so the request is cancelled. The squad entry stays registered.";
    case "expired":
      return "This request expired before all four members approved, so the entry was not withdrawn. The squad leader can start a new request if the tournament is still open.";
  }
}

/** Outcome copy for a successful decision, from the database's own answer. */
export function respondOutcomeMessage(outcome: unknown): string {
  if (outcome === "completed") return "All four members approved. The squad entry is withdrawn. Withdrawal is permanent.";
  if (outcome === "cancelled") return "You declined. The withdrawal request is cancelled, and the squad entry stays registered.";
  if (outcome === "pending") return "Your approval is recorded. The withdrawal completes only when all four members approve.";
  return "Your decision is recorded.";
}
