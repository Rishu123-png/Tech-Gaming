"use client";

import { AuthForm } from "@/components/auth/AuthForm";
import { SubmitButton, TextField } from "@/components/auth/fields";
import { createTournamentAction, updateTournamentAction } from "@/app/actions/admin";
import { createOrganiserTournamentAction, updateOrganiserTournamentAction } from "@/app/actions/organiser";
import { entryFeeLabel, TOURNAMENT_ENTRY_FEE_TYPE, TOURNAMENT_FORMATS, TOURNAMENT_STATUSES, TOURNAMENT_STATUS_LABELS } from "@/lib/admin/constants";
import { tournamentFormSchema } from "@/lib/admin/tournament-schema";
import { selectClass } from "./AdminUi";

export interface TournamentDefaults {
  title: string;
  slug: string;
  format: "solo" | "squad";
  /** Stored per tournament. Absent on create, where the value the server writes is shown instead. */
  entry_fee_type?: string;
  status: (typeof TOURNAMENT_STATUSES)[number];
  starts_at: string;
  ends_at: string;
  registration_deadline: string;
}

const FORMAT_LABELS = { solo: "Solo", squad: "Squad" } as const;

/**
 * Create and edit form. Dates are entered in IST (the site's timezone).
 * `formatLocked` disables the format field once a tournament has entries, because changing it would leave
 * existing registrations in the wrong format. The server enforces the same rule.
 */
export function TournamentForm({
  mode,
  tournamentId,
  defaults,
  formatLocked = false,
  scope = "admin",
}: {
  mode: "create" | "edit";
  tournamentId?: string;
  defaults: TournamentDefaults;
  formatLocked?: boolean;
  /** "admin" = Master Admin actions; "organiser" = own tournaments only (server-checked, Phase 3). */
  scope?: "admin" | "organiser";
}) {
  const action =
    scope === "organiser"
      ? mode === "create"
        ? createOrganiserTournamentAction
        : updateOrganiserTournamentAction.bind(null, tournamentId ?? "")
      : mode === "create"
        ? createTournamentAction
        : updateTournamentAction.bind(null, tournamentId ?? "");

  return (
    <AuthForm action={action} schema={tournamentFormSchema} className="flex flex-col gap-6">
      {({ errors, values }) => {
        const v = (key: keyof TournamentDefaults) => values[key] ?? defaults[key] ?? "";
        return (
          <>
            <div className="grid gap-5 md:grid-cols-2">
              <div className="md:col-span-2">
                <TextField
                  name="title"
                  label="Tournament title"
                  defaultValue={v("title")}
                  error={errors.title}
                  hint="3 to 120 characters, shown to players."
                  maxLength={120}
                  required
                />
              </div>
              <TextField
                name="slug"
                label="URL slug"
                defaultValue={v("slug")}
                error={errors.slug}
                hint="Lowercase letters, numbers and dashes. Must be unique."
                maxLength={80}
                required
              />
              <Select name="status" label="Status" value={v("status")} error={errors.status} hint="Drafts are hidden from players.">
                {TOURNAMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {TOURNAMENT_STATUS_LABELS[s]}
                  </option>
                ))}
              </Select>
              <Select
                name="format"
                label="Format"
                value={v("format")}
                error={errors.format}
                disabled={formatLocked}
                hint={formatLocked ? "Locked: this tournament already has entries." : "Solo players or squads of four."}
              >
                {TOURNAMENT_FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {FORMAT_LABELS[f]}
                  </option>
                ))}
              </Select>
              <ReadOnlyField label="Game" value="Free Fire" hint="The only game the database supports today." />
              <TextField
                name="registration_deadline"
                label="Registration closes (IST)"
                type="datetime-local"
                defaultValue={v("registration_deadline")}
                error={errors.registration_deadline}
                hint="Optional. Must be at or before the start."
              />
              <TextField
                name="starts_at"
                label="Starts (IST)"
                type="datetime-local"
                defaultValue={v("starts_at")}
                error={errors.starts_at}
                hint="Required for upcoming and live tournaments."
              />
              <TextField
                name="ends_at"
                label="Ends (IST)"
                type="datetime-local"
                defaultValue={v("ends_at")}
                error={errors.ends_at}
                hint="Optional. Must be after the start."
              />
              <ReadOnlyField
                label="Entry fee"
                value={entryFeeLabel(defaults.entry_fee_type ?? TOURNAMENT_ENTRY_FEE_TYPE)}
                hint="Stored on this tournament. The database currently accepts only the free setting."
              />
            </div>
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
              <SubmitButton>{mode === "create" ? "Create tournament" : "Save changes"}</SubmitButton>
            </div>
          </>
        );
      }}
    </AuthForm>
  );
}

function Select({
  name,
  label,
  value,
  error,
  hint,
  disabled,
  children,
}: {
  name: string;
  label: string;
  value: string;
  error?: string;
  hint?: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const id = `field-${name}`;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-display text-sm font-bold uppercase tracking-wider text-mist">
        {label}
      </label>
      <select
        id={id}
        name={name}
        defaultValue={value}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined}
        className={`${selectClass} ${error ? "border-live/70" : ""} disabled:opacity-60`}
      >
        {children}
      </select>
      {hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-semibold text-live">
          {error}
        </p>
      ) : null}
      {disabled ? <input type="hidden" name={name} value={value} /> : null}
    </div>
  );
}

function ReadOnlyField({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="font-display text-sm font-bold uppercase tracking-wider text-mist">{label}</span>
      <p className="flex min-h-12 items-center rounded-md border border-line bg-panel-raised px-3 text-base text-paper">{value}</p>
      {hint ? <p className="text-sm text-muted">{hint}</p> : null}
    </div>
  );
}

