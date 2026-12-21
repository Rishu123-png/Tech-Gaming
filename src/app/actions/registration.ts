"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SupabaseNotConfiguredError } from "@/lib/supabase/env";
import type { FormState } from "@/lib/auth/form-state";
import { GENERIC_REGISTRATION_ERROR, registrationErrorMessage } from "@/lib/registration/errors";
import {
  fieldErrorsFrom,
  formFields,
  invitationDecisionSchema,
  inviteSchema,
  squadCreateSchema,
  squadTournamentSchema,
  tournamentIdSchema,
  withdrawSchema,
  withdrawalDecisionSchema,
  withdrawalRequestSchema,
} from "@/lib/registration/schemas";
import { respondOutcomeMessage } from "@/lib/registration/withdrawal";
import { inviteStatusResult } from "@/lib/registration/invite-status";
import type { z } from "zod";

/**
 * Registration server actions. Each action validates its input, then calls exactly one RPC through the
 * signed-in player's own Supabase client. No table is written directly, and no service role is used.
 * The database enforces every rule (eligibility, deadlines, consent, limits, permanence) again.
 */

const NOT_CONFIGURED = "Registration is not connected yet. The site owner needs to finish the Supabase setup.";

type RpcOutcome = { ok: true; data: unknown } | { ok: false; message: string };

async function callRpc(fn: string, args: Record<string, unknown>): Promise<RpcOutcome> {
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch (err) {
    if (err instanceof SupabaseNotConfiguredError) return { ok: false, message: NOT_CONFIGURED };
    throw err;
  }
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    // RAISE EXCEPTION messages are stable error codes. Anything unexpected becomes the generic message.
    return { ok: false, message: registrationErrorMessage(error.message) };
  }
  return { ok: true, data };
}

/** Validates the form, runs one RPC, and returns the form state. Errors are safe, player-facing text. */
async function run<S extends z.ZodType>(
  schema: S,
  formData: FormData,
  rpc: (input: z.output<S>) => Promise<RpcOutcome>,
  success: string | ((data: unknown) => string),
): Promise<FormState> {
  const raw = formFields(formData);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error), values: raw };
  }
  let outcome: RpcOutcome;
  try {
    outcome = await rpc(parsed.data);
  } catch {
    revalidatePath("/dashboard", "layout");
    return { status: "error", message: GENERIC_REGISTRATION_ERROR, values: raw };
  }
  // Refresh after a refusal too, so a request that has just expired or been decided stops offering buttons.
  revalidatePath("/dashboard", "layout");
  if (!outcome.ok) return { status: "error", message: outcome.message, values: raw };
  return { status: "success", message: typeof success === "function" ? success(outcome.data) : success };
}

export async function registerSoloAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return run(tournamentIdSchema, formData, ({ tournamentId }) => callRpc("register_solo", { p_tournament_id: tournamentId }), "You're registered for this tournament.");
}

export async function withdrawRegistrationAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return run(
    withdrawSchema,
    formData,
    ({ registrationId }) => callRpc("withdraw_registration", { p_registration_id: registrationId }),
    "Your entry has been withdrawn. Withdrawal is permanent.",
  );
}

export async function createSquadAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return run(
    squadCreateSchema,
    formData,
    ({ name }) => callRpc("create_squad", { p_name: name }),
    "Squad created. Invite your teammates by Player ID.",
  );
}

export async function inviteToSquadAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return run(
    inviteSchema,
    formData,
    ({ teamId, playerId }) => callRpc("invite_to_squad", { p_team_id: teamId, p_player_public_id: playerId }).then((outcome) => (outcome.ok ? inviteStatusResult(outcome.data) : outcome)),
    "Invitation sent. It stays open for seven days.",
  );
}

export async function respondToInvitationAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return run(
    invitationDecisionSchema,
    formData,
    ({ invitationId, decision }) => callRpc("respond_to_squad_invitation", { p_invitation_id: invitationId, p_accept: decision === "accept" }),
    "Response saved.",
  );
}

export async function registerSquadAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return run(
    squadTournamentSchema,
    formData,
    ({ tournamentId, teamId }) => callRpc("register_squad", { p_tournament_id: tournamentId, p_team_id: teamId }),
    "Your squad is registered for this tournament.",
  );
}

export async function grantSquadConsentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return run(
    squadTournamentSchema,
    formData,
    ({ tournamentId, teamId }) => callRpc("grant_squad_registration_consent", { p_tournament_id: tournamentId, p_team_id: teamId }),
    "You've agreed to this squad's registration.",
  );
}

export async function revokeSquadConsentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return run(
    squadTournamentSchema,
    formData,
    ({ tournamentId, teamId }) => callRpc("revoke_squad_registration_consent", { p_tournament_id: tournamentId, p_team_id: teamId }),
    "Your consent has been withdrawn.",
  );
}

/**
 * Squad withdrawal consent. The leader starts a request; each registered member decides once. None of these
 * actions writes a table or changes registration status: the database does that, only when all four approve.
 */
export async function requestSquadWithdrawalAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return run(
    withdrawalRequestSchema,
    formData,
    ({ registrationId }) => callRpc("request_squad_withdrawal", { p_registration_id: registrationId }),
    "Withdrawal request sent. All four members must approve it before the entry is withdrawn.",
  );
}

export async function respondToWithdrawalAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return run(
    withdrawalDecisionSchema,
    formData,
    ({ requestId, decision }) =>
      callRpc("respond_to_withdrawal_request", { p_request_id: requestId, p_approve: decision === "approve" }),
    (data) => respondOutcomeMessage(data),
  );
}
