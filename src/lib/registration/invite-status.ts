import { registrationErrorMessage } from "./errors";

/**
 * invite_to_squad returns a status object instead of raising, so a refused lookup is still logged.
 * This maps that object to the form result. OK is the only success. Any other value, including a missing or
 * malformed status, becomes the safe message for that code, or the generic one.
 */
export type InviteStatusResult = { ok: true; data: unknown } | { ok: false; message: string };

export function inviteStatusResult(data: unknown): InviteStatusResult {
  const status = (data as { status?: unknown } | null | undefined)?.status;
  if (status === "OK") return { ok: true, data };
  const code = typeof status === "string" ? status : "INTERNAL_ERROR";
  return { ok: false, message: registrationErrorMessage(code) };
}
