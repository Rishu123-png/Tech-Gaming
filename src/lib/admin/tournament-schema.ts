/**
 * Tournament create/edit validation. Shared by the form (fast feedback) and the server actions (authoritative).
 * The rules mirror the database CHECK constraints on public.tournaments. Dates are entered in IST.
 */
import { z } from "zod";
import { SITE_UTC_OFFSET, TOURNAMENT_FORMATS, TOURNAMENT_STATUSES } from "./constants";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IST_LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

const text = (v: unknown) => (typeof v === "string" ? v : "");

/** "YYYY-MM-DDTHH:mm" in IST → ISO timestamp with the IST offset. Returns null if the value is not a real date. */
export function istLocalToIso(local: string): string | null {
  const m = IST_LOCAL.exec(local);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59) return null;
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return `${local}:00${SITE_UTC_OFFSET}`;
}

/** Stored ISO timestamp → "YYYY-MM-DDTHH:mm" in IST, for datetime-local inputs. */
export function isoToIstLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return "";
  return new Date(t.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

const optionalIstDateTime = z.preprocess(
  (v) => text(v).trim(),
  z
    .string()
    .refine((v) => v === "" || istLocalToIso(v) !== null, { error: "Enter a valid date and time." })
    .transform((v) => (v === "" ? null : istLocalToIso(v))),
);

export const tournamentFormSchema = z
  .object({
    title: z.preprocess(
      (v) => text(v).trim(),
      z
        .string()
        .min(3, { error: "Title must be at least 3 characters." })
        .max(120, { error: "Title must be 120 characters or fewer." }),
    ),
    slug: z.preprocess(
      (v) => text(v).trim().toLowerCase(),
      z
        .string()
        .min(3, { error: "Slug must be at least 3 characters." })
        .max(80, { error: "Slug must be 80 characters or fewer." })
        .regex(SLUG, { error: "Use lowercase letters, numbers and single dashes, for example summer-cup-2027." }),
    ),
    format: z.enum(TOURNAMENT_FORMATS, { error: "Choose Solo or Squad." }),
    status: z.enum(TOURNAMENT_STATUSES, { error: "Choose a valid status." }),
    starts_at: optionalIstDateTime,
    ends_at: optionalIstDateTime,
    registration_deadline: optionalIstDateTime,
  })
  .superRefine((v, ctx) => {
    if (v.starts_at && v.ends_at && new Date(v.ends_at) < new Date(v.starts_at)) {
      ctx.addIssue({ code: "custom", path: ["ends_at"], message: "The end must be after the start." });
    }
    if (v.registration_deadline && v.starts_at && new Date(v.registration_deadline) > new Date(v.starts_at)) {
      ctx.addIssue({
        code: "custom",
        path: ["registration_deadline"],
        message: "Registration must close at or before the start.",
      });
    }
    if ((v.status === "upcoming" || v.status === "live") && !v.starts_at) {
      ctx.addIssue({
        code: "custom",
        path: ["starts_at"],
        message: "Upcoming and live tournaments need a start date and time.",
      });
    }
  });

export type TournamentFormValues = z.output<typeof tournamentFormSchema>;

/** Maps Postgres errors from tournament writes to field messages or a page message. */
export function messageForTournamentDbError(message: string | undefined | null, code?: string): { field?: string; message: string } {
  if (code === "23505" || /tournaments_slug_key/.test(message ?? "")) {
    return { field: "slug", message: "Another tournament already uses this slug." };
  }
  if (code === "42501" || /ADMIN_REQUIRED|row-level security/i.test(message ?? "")) {
    return { message: "Your administrator access could not be confirmed. Sign in again and retry." };
  }
  if (/tournaments_dates_order/.test(message ?? "")) return { field: "ends_at", message: "The end must be after the start." };
  if (/tournaments_deadline_before_start/.test(message ?? "")) {
    return { field: "registration_deadline", message: "Registration must close at or before the start." };
  }
  if (/tournaments_title_check/.test(message ?? "")) return { field: "title", message: "Check the title length." };
  if (/tournaments_slug_format/.test(message ?? "")) {
    return { field: "slug", message: "Use lowercase letters, numbers and single dashes." };
  }
  return { message: "The tournament could not be saved. Check the fields and try again." };
}

/**
 * Messages for organiser writes (Phase 3). A refused row for an organiser means "not your tournament" or
 * "your organiser access is not active"; it never implies Master Admin access.
 */
export function messageForOrganiserDbError(message: string | undefined | null, code?: string): { field?: string; message: string } {
  if (/ORGANISER_NOT_ACTIVE/.test(message ?? "")) {
    return { message: "Your organiser access is not active, so this tournament cannot be saved. Contact the Master Admin." };
  }
  if (/TOURNAMENT_OWNER_LOCKED/.test(message ?? "")) {
    return { message: "Only the Master Admin can change a tournament's organiser." };
  }
  if (/TOURNAMENT_OWNER_REQUIRED/.test(message ?? "")) {
    return { message: "Every tournament needs an organiser. Your organiser identity could not be confirmed." };
  }
  if (code === "42501" || /row-level security|permission denied/i.test(message ?? "")) {
    return { message: "You can only create or change tournaments that you organise." };
  }
  return messageForTournamentDbError(message, code);
}
