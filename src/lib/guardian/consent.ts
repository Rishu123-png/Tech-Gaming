import "server-only";
import { createHash, randomBytes } from "node:crypto";

/**
 * Guardian email confirmation (applicants aged 13-17).
 *
 * - The token is 32 random bytes, base64url encoded. It is shown only in the emailed link.
 * - The database stores only SHA-256(token) (guardian_consents.token_hash). The raw token is never stored.
 * - Email is sent through Resend. The sending domain and the API key are configured in Vercel by the owner:
 *     RESEND_API_KEY    the Resend API key (secret, never shown or logged)
 *     GUARDIAN_EMAIL_FROM  a sender on a domain verified in Resend, e.g. "TECH GAMER <consent@yourdomain>"
 * - If either variable is missing, no email is sent and sign-up for under-18 applicants is refused.
 */

/** Link lifetime. Matches the 7-day interval in apply/handle_new_user (20261222120605). */
export const GUARDIAN_LINK_DAYS = 7;

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const SEND_TIMEOUT_MS = 10_000;

export function newGuardianToken(): string {
  return randomBytes(32).toString("base64url");
}

/** SHA-256 hex digest of the token, exactly as confirm_guardian_consent computes it. */
export function guardianTokenHash(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export type GuardianMailConfig = { apiKey: string; from: string };

/** Reads the mail configuration. Returns null when either value is missing, so nothing is sent. */
export function guardianMailConfig(env: NodeJS.ProcessEnv = process.env): GuardianMailConfig | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.GUARDIAN_EMAIL_FROM?.trim();
  if (!apiKey || !from) return null;
  return { apiKey, from };
}

export type GuardianMailResult = { ok: true } | { ok: false; reason: "not-configured" | "send-failed" };

export type GuardianMailInput = {
  to: string;
  applicantName: string;
  confirmUrl: string;
  siteOrigin: string;
};

/** The email text. It names the player and states what confirming means. It does not include date of birth or the applicant's email. */
export function guardianEmailText(input: GuardianMailInput): string {
  return [
    `Hello,`,
    ``,
    `${input.applicantName} has asked to create a TECH GAMER player account. TECH GAMER is a Free Fire tournament platform, and players under 18 need a parent or legal guardian to agree before the account can be completed.`,
    ``,
    `Please read our Terms & Conditions and Privacy Policy first:`,
    `${input.siteOrigin}/terms`,
    `${input.siteOrigin}/privacy`,
    ``,
    `If you agree on the player's behalf, confirm using this link. It can be used once and expires in ${GUARDIAN_LINK_DAYS} days:`,
    input.confirmUrl,
    ``,
    `If you do not agree, or you did not expect this email, do nothing. No account will be completed.`,
    ``,
    `TECH GAMER`,
  ].join("\n");
}

/**
 * Sends the guardian confirmation email through Resend. Never logs the token, the link or the key.
 * `fetchImpl` is injectable for tests.
 */
export async function sendGuardianConsentEmail(
  input: GuardianMailInput,
  opts: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch } = {},
): Promise<GuardianMailResult> {
  const config = guardianMailConfig(opts.env);
  if (!config) return { ok: false, reason: "not-configured" };

  const doFetch = opts.fetchImpl ?? fetch;
  try {
    const res = await doFetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: config.from,
        to: [input.to],
        subject: "Confirm consent for a TECH GAMER player account",
        text: guardianEmailText(input),
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, reason: "send-failed" };
    return { ok: true };
  } catch {
    return { ok: false, reason: "send-failed" };
  }
}
