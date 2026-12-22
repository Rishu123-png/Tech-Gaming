import { z } from "zod";
import {
  DOB_EARLIEST_YEAR,
  GUARDIAN_CONSENT_AGE,
  MIN_AGE_YEARS,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from "./policy";

/**
 * Validation shared by client forms and server actions.
 * Client checks are for speed and clarity only; server actions parse the same schemas again,
 * and the database enforces the same rules with CHECK constraints and functions.
 */

const NAME_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9 ._-]{0,30}[A-Za-z0-9])?$/;
const IGN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9 ._-]{0,18}[A-Za-z0-9])?$/;
const UID_PATTERN = /^[0-9]{8,12}$/;
const INSTAGRAM_PATTERN = /^[A-Za-z0-9._]{1,30}$/;
const KICK_PATTERN = /^[A-Za-z0-9_-]{3,25}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const text = (v: unknown) => (typeof v === "string" ? v : "");

export const emailSchema = z.preprocess(
  (v) => text(v).trim().toLowerCase(),
  z.email({ error: "Enter a valid email address." }).max(254, { error: "Email address is too long." }),
);

export const passwordSchema = z
  .string({ error: "Enter a password." })
  .min(PASSWORD_MIN_LENGTH, { error: `Use at least ${PASSWORD_MIN_LENGTH} characters.` })
  .max(PASSWORD_MAX_LENGTH, { error: `Use at most ${PASSWORD_MAX_LENGTH} characters.` })
  .refine((p) => /[A-Za-z]/.test(p) && /[0-9]/.test(p), { error: "Use at least one letter and one number." });

export const playerNameSchema = z.preprocess(
  (v) => text(v).trim(),
  z
    .string()
    .min(2, { error: "Player name must be at least 2 characters." })
    .max(32, { error: "Player name must be 32 characters or fewer." })
    .regex(NAME_PATTERN, { error: "Use letters, numbers, spaces, dots, dashes or underscores." }),
);

export const ignSchema = z.preprocess(
  (v) => text(v).trim(),
  z
    .string()
    .min(2, { error: "Free Fire IGN must be at least 2 characters." })
    .max(20, { error: "Free Fire IGN must be 20 characters or fewer." })
    .regex(IGN_PATTERN, { error: "Use letters, numbers, spaces, dots, dashes or underscores." }),
);

export const uidSchema = z.preprocess(
  (v) => text(v).trim(),
  z.string().regex(UID_PATTERN, { error: "Free Fire UID must be 8 to 12 digits." }),
);

/** Optional social handles: blank is allowed, and a leading "@" is removed. */
export const instagramSchema = z.preprocess(
  (v) => text(v).trim().replace(/^@/, ""),
  z
    .string()
    .max(30, { error: "Instagram usernames are 30 characters or fewer." })
    .refine((v) => v === "" || INSTAGRAM_PATTERN.test(v), {
      error: "Use letters, numbers, dots and underscores only.",
    }),
);

export const kickSchema = z.preprocess(
  (v) => text(v).trim(),
  z
    .string()
    .max(25, { error: "Kick usernames are 25 characters or fewer." })
    .refine((v) => v === "" || KICK_PATTERN.test(v), {
      error: "Use 3 to 25 letters, numbers, dashes or underscores.",
    }),
);

/** Returns the age in whole years on `today` (UTC date). */
export function ageOn(dob: Date, today: Date = new Date()): number {
  let age = today.getUTCFullYear() - dob.getUTCFullYear();
  const m = today.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < dob.getUTCDate())) age -= 1;
  return age;
}

export type DobCheck = { ok: true; age: number } | { ok: false; message: string };

/** Validates a YYYY-MM-DD date of birth against the eligibility rules (draft values in policy.ts). */
export function checkDateOfBirth(value: string, today: Date = new Date()): DobCheck {
  if (!DATE_PATTERN.test(value)) return { ok: false, message: "Enter your date of birth." };
  const dob = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(dob.getTime()) || dob.toISOString().slice(0, 10) !== value) {
    return { ok: false, message: "Enter a valid date." };
  }
  if (dob.getUTCFullYear() < DOB_EARLIEST_YEAR) return { ok: false, message: "Enter a valid date of birth." };
  if (dob.getTime() > today.getTime()) return { ok: false, message: "Date of birth cannot be in the future." };
  const age = ageOn(dob, today);
  if (age < MIN_AGE_YEARS) {
    return { ok: false, message: `You must be at least ${MIN_AGE_YEARS} years old to create an account.` };
  }
  return { ok: true, age };
}

export const dateOfBirthSchema = z.preprocess(
  (v) => text(v).trim(),
  z.string().superRefine((value, ctx) => {
    const result = checkDateOfBirth(value);
    if (!result.ok) ctx.addIssue({ code: "custom", message: result.message });
  }),
);

/** A checkbox submitted by a form: present ("on") means checked. */
const checkbox = (message: string) =>
  z.preprocess((v) => v === "on" || v === "true" || v === true, z.literal(true, { error: message }));

export const signUpSchema = z
  .object({
    player_name: playerNameSchema,
    email: emailSchema,
    password: passwordSchema,
    confirm_password: z.string(),
    date_of_birth: dateOfBirthSchema,
    accept_terms: checkbox("Accept the Terms & Conditions to continue."),
    acknowledge_privacy: checkbox("Acknowledge the Privacy Policy to continue."),
    guardian_consent: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
    // Required for applicants under 18. We email this address; the account stays incomplete until it confirms.
    guardian_email: z.preprocess((v) => text(v).trim().toLowerCase(), z.string()),
  })
  .superRefine((v, ctx) => {
    if (v.password !== v.confirm_password) {
      ctx.addIssue({ code: "custom", path: ["confirm_password"], message: "Passwords do not match." });
    }
    const dob = checkDateOfBirth(v.date_of_birth);
    if (dob.ok && dob.age < GUARDIAN_CONSENT_AGE) {
      if (!v.guardian_consent) {
        ctx.addIssue({
          code: "custom",
          path: ["guardian_consent"],
          message: `Players under ${GUARDIAN_CONSENT_AGE} need a parent or guardian to agree before they can register.`,
        });
      }
      const guardian = emailSchema.safeParse(v.guardian_email);
      if (!guardian.success) {
        ctx.addIssue({
          code: "custom",
          path: ["guardian_email"],
          message: "Enter your parent or guardian's email address. We will ask them to confirm.",
        });
      } else if (guardian.data === v.email) {
        ctx.addIssue({
          code: "custom",
          path: ["guardian_email"],
          message: "Use your parent or guardian's own email address, not your own.",
        });
      }
    }
  });

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, { error: "Enter your password." }).max(PASSWORD_MAX_LENGTH),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z
  .object({ password: passwordSchema, confirm_password: z.string() })
  .superRefine((v, ctx) => {
    if (v.password !== v.confirm_password) {
      ctx.addIssue({ code: "custom", path: ["confirm_password"], message: "Passwords do not match." });
    }
  });

export const onboardingSchema = z
  .object({
    player_name: playerNameSchema,
    date_of_birth: dateOfBirthSchema,
    accept_terms: checkbox("Accept the Terms & Conditions to continue."),
    acknowledge_privacy: checkbox("Acknowledge the Privacy Policy to continue."),
    guardian_consent: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
    // Needed only if the applicant is under 18 and has no guardian request yet. The action decides that.
    guardian_email: z.preprocess((v) => text(v).trim().toLowerCase(), z.string()),
  })
  .superRefine((v, ctx) => {
    const dob = checkDateOfBirth(v.date_of_birth);
    if (dob.ok && dob.age < GUARDIAN_CONSENT_AGE && !v.guardian_consent) {
      ctx.addIssue({
        code: "custom",
        path: ["guardian_consent"],
        message: `Players under ${GUARDIAN_CONSENT_AGE} need a parent or guardian to agree before they can register.`,
      });
    }
    if (v.guardian_email !== "" && !emailSchema.safeParse(v.guardian_email).success) {
      ctx.addIssue({ code: "custom", path: ["guardian_email"], message: "Enter a valid email address for your parent or guardian." });
    }
  });

export const profileSchema = z.object({
  player_name: playerNameSchema,
  free_fire_ign: ignSchema,
  instagram_username: instagramSchema,
  kick_username: kickSchema,
});

export const setUidSchema = z.object({ free_fire_uid: uidSchema });

export const uidChangeSchema = z.object({
  requested_uid: uidSchema,
  reason: z.preprocess(
    (v) => text(v).trim(),
    z.string().max(500, { error: "Keep the reason under 500 characters." }),
  ),
});

export type FieldErrors = Record<string, string>;

/** Converts zod issues into a single message per field (first issue wins). */
export function fieldErrorsFrom(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/** Reads a FormData into a plain object of strings (files are not expected). */
export function formValues(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}
