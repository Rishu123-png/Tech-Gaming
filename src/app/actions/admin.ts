"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAdminAccess } from "@/lib/admin/access";
import { TOURNAMENT_ENTRY_FEE_TYPE, TOURNAMENT_GAME } from "@/lib/admin/constants";
import { tournamentHasRegistrations } from "@/lib/admin/queries";
import { messageForTournamentDbError, tournamentFormSchema } from "@/lib/admin/tournament-schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SupabaseNotConfiguredError } from "@/lib/supabase/env";
import { fieldErrorsFrom, formValues } from "@/lib/account/validation";
import type { FormState } from "@/lib/auth/form-state";

/**
 * Admin tournament writes. Each action:
 *  1. checks admin access on the server (getAdminAccess),
 *  2. validates with the shared schema,
 *  3. writes with the admin's own JWT, so the admin INSERT/UPDATE policies and grants apply.
 * Audit rows are written by the existing database trigger (audit_admin_tournament_change), not here.
 */

const NOT_CONFIGURED: FormState = { status: "error", message: "Supabase is not connected yet. Check the site setup." };
const FORBIDDEN: FormState = { status: "error", message: "Your administrator access could not be confirmed. Sign in again and retry." };

function keep(values: Record<string, string>) {
  return values;
}

async function guard(): Promise<{ ok: true } | { ok: false; state: FormState }> {
  const access = await getAdminAccess();
  if (access.status === "not-configured") return { ok: false, state: NOT_CONFIGURED };
  if (access.status !== "admin") return { ok: false, state: FORBIDDEN };
  return { ok: true };
}

function payloadFrom(values: ReturnType<typeof tournamentFormSchema.parse>) {
  return {
    title: values.title,
    slug: values.slug,
    format: values.format,
    status: values.status,
    starts_at: values.starts_at,
    ends_at: values.ends_at,
    registration_deadline: values.registration_deadline,
  };
}

export async function createTournamentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const g = await guard();
  if (!g.ok) return g.state;

  const raw = formValues(formData);
  const parsed = tournamentFormSchema.safeParse(raw);
  if (!parsed.success) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error), values: keep(raw) };
  }

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch (err) {
    if (err instanceof SupabaseNotConfiguredError) return NOT_CONFIGURED;
    throw err;
  }

  // Every tournament has an owner. A Master Admin's own tournaments belong to the admin's organiser identity (Phase 3).
  const { data: organiserId, error: organiserError } = await supabase.rpc("current_organiser_id");
  if (organiserError || typeof organiserId !== "string") {
    return { status: "error", message: "Your organiser identity could not be confirmed, so the tournament was not created. Try again." };
  }

  const { data, error } = await supabase
    .from("tournaments")
    .insert({
      ...payloadFrom(parsed.data),
      game: TOURNAMENT_GAME,
      entry_fee_type: TOURNAMENT_ENTRY_FEE_TYPE,
      organiser_id: organiserId,
    })
    .select("id")
    .single();

  if (error || !data) {
    const mapped = messageForTournamentDbError(error?.message, error?.code);
    return mapped.field
      ? { status: "error", message: mapped.message, fieldErrors: { [mapped.field]: mapped.message }, values: keep(raw) }
      : { status: "error", message: mapped.message, values: keep(raw) };
  }

  revalidatePath("/admin", "layout");
  redirect(`/admin/tournaments/${data.id}?created=1`);
}

export async function updateTournamentAction(tournamentId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const g = await guard();
  if (!g.ok) return g.state;

  if (!/^[0-9a-f-]{36}$/i.test(tournamentId)) return { status: "error", message: "This tournament could not be found." };

  const raw = formValues(formData);
  const parsed = tournamentFormSchema.safeParse(raw);
  if (!parsed.success) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error), values: keep(raw) };
  }

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch (err) {
    if (err instanceof SupabaseNotConfiguredError) return NOT_CONFIGURED;
    throw err;
  }

  // The format decides how entries are made (solo player vs squad). Changing it after entries exist would
  // leave existing registrations in the wrong format, so it is blocked here.
  const { data: current, error: currentError } = await supabase
    .from("tournaments")
    .select("format")
    .eq("id", tournamentId)
    .maybeSingle();
  if (currentError) return { status: "error", message: "The tournament could not be loaded. Try again." };
  if (!current) return { status: "error", message: "This tournament could not be found." };

  if (current.format !== parsed.data.format) {
    const check = await tournamentHasRegistrations(tournamentId);
    if (!check.ok) return { status: "error", message: "We could not check existing entries. Try again." };
    if (check.data) {
      return {
        status: "error",
        message: "This tournament already has entries, so its format cannot be changed.",
        fieldErrors: { format: "Format is locked once entries exist." },
        values: keep(raw),
      };
    }
  }

  const { data, error } = await supabase
    .from("tournaments")
    .update(payloadFrom(parsed.data))
    .eq("id", tournamentId)
    .select("id");

  if (error) {
    const mapped = messageForTournamentDbError(error.message, error.code);
    return mapped.field
      ? { status: "error", message: mapped.message, fieldErrors: { [mapped.field]: mapped.message }, values: keep(raw) }
      : { status: "error", message: mapped.message, values: keep(raw) };
  }
  if (!data || data.length === 0) return { status: "error", message: "This tournament could not be updated. It may have been removed." };

  revalidatePath("/admin", "layout");
  return { status: "success", message: "Tournament saved." };
}
