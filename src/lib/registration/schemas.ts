import { z } from "zod";

/**
 * Server-side input validation for registration actions. The database checks the same rules again;
 * these schemas exist so bad input never reaches an RPC, and so error messages are clear.
 */

const text = (v: unknown) => (typeof v === "string" ? v : "");

export const uuidSchema = z.uuid({ error: "That item could not be found." });

/** Squad names: 2 to 32 characters; letters, numbers, spaces, dots, underscores or hyphens; alphanumeric at both ends. */
export const SQUAD_NAME_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9 ._-]{0,30}[A-Za-z0-9])?$/;

export const squadNameSchema = z.preprocess(
  (v) => text(v).trim(),
  z
    .string({ error: "Enter a squad name." })
    .min(2, { error: "Squad name must be at least 2 characters." })
    .max(32, { error: "Squad name must be 32 characters or fewer." })
    .regex(SQUAD_NAME_PATTERN, {
      error: "Use letters, numbers, spaces, dots, underscores or hyphens, starting and ending with a letter or number.",
    }),
);

/** Player IDs look like TG-123456. Input is trimmed and upper-cased before the check. */
export const PLAYER_ID_PATTERN = /^TG-[0-9]{6}$/;

export const playerIdSchema = z.preprocess(
  (v) => text(v).trim().toUpperCase(),
  z.string({ error: "Enter a Player ID." }).regex(PLAYER_ID_PATTERN, { error: "Player IDs look like TG-123456." }),
);

export const squadCreateSchema = z.object({ name: squadNameSchema });
export const tournamentIdSchema = z.object({ tournamentId: uuidSchema });
export const registrationIdSchema = z.object({ registrationId: uuidSchema });
export const invitationIdSchema = z.object({ invitationId: uuidSchema });
export const squadTeamSchema = z.object({ teamId: uuidSchema });
export const squadTournamentSchema = z.object({ tournamentId: uuidSchema, teamId: uuidSchema });

/** Withdrawal needs an explicit confirmation field, sent only from the confirmation step. */
export const withdrawSchema = z.object({
  registrationId: uuidSchema,
  confirm: z.literal("yes", { error: "Confirm that you understand withdrawal is permanent." }),
});

/** Squad withdrawal request: the leader confirms that all four members must approve. */
export const withdrawalRequestSchema = z.object({
  registrationId: uuidSchema,
  confirm: z.literal("yes", { error: "Confirm that all four members must approve before the entry is withdrawn." }),
});

/** One member's decision on one request. The database checks who is asking; this only checks the shape. */
export const withdrawalDecisionSchema = z.object({
  requestId: uuidSchema,
  decision: z.enum(["approve", "decline"], { error: "Choose approve or decline." }),
});

export const inviteSchema = z.object({
  teamId: uuidSchema,
  playerId: playerIdSchema,
});

export const invitationDecisionSchema = z.object({
  invitationId: uuidSchema,
  decision: z.enum(["accept", "decline"], { error: "Choose accept or decline." }),
});

/** Reads the fields of a FormData-like object as plain strings. */
export function formFields(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

/** First message per field, for inline display. */
export function fieldErrorsFrom(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
