"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getOrganiserAccess } from "@/lib/organiser/access";
import { TOURNAMENT_ENTRY_FEE_TYPE, TOURNAMENT_GAME } from "@/lib/admin/constants";
import { messageForOrganiserDbError, tournamentFormSchema } from "@/lib/admin/tournament-schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SupabaseNotConfiguredError } from "@/lib/supabase/env";
import { fieldErrorsFrom, formValues } from "@/lib/account/validation";
import type { FormState } from "@/lib/auth/form-state";

/**
 * Organiser tournament writes (Milestone 5, Phase 3).
 *  1. The organiser gate (getOrganiserAccess) checks the session on the server.
 *  2. The OWNER is taken from the database (current_organiser_id), never from the form or the URL.
 *  3. The write uses the organiser's own JWT, so the RLS policies, the owner trigger and the audit trigger all apply.
 *     An organiser can only create tournaments they own and only edit tournaments whose organiser_id is their own.
 * The Master Admin has its own actions in ./admin (a Master Admin organiser identity is also allowed here).
 */

const NOT_CONFIGURED: FormState = { status: "error", message: "Supabase is not connected yet. Check the site setup." };
const FORBIDDEN: FormState = {
  status: "error",
  message: "Your organiser access could not be confirmed. Sign in again, or contact the Master Admin if your access was changed.",
};

function keep(values: Record<string, string>) {
  return values;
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

export async function createOrganiserTournamentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const access = await getOrganiserAccess();
  if (access.status === "not-configured") return NOT_CONFIGURED;
  if (access.status !== "organiser") return FORBIDDEN;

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

  const { data, error } = await supabase
    .from("tournaments")
    .insert({
      ...payloadFrom(parsed.data),
      game: TOURNAMENT_GAME,
      entry_fee_type: TOURNAMENT_ENTRY_FEE_TYPE,
      organiser_id: access.organiserId,
    })
    .select("id")
    .single();

  if (error || !data) {
    const mapped = messageForOrganiserDbError(error?.message, error?.code);
    return mapped.field
      ? { status: "error", message: mapped.message, fieldErrors: { [mapped.field]: mapped.message }, values: keep(raw) }
      : { status: "error", message: mapped.message, values: keep(raw) };
  }

  revalidatePath("/organiser", "layout");
  redirect(`/organiser/tournaments/${data.id}?created=1`);
}

export async function updateOrganiserTournamentAction(tournamentId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const access = await getOrganiserAccess();
  if (access.status === "not-configured") return NOT_CONFIGURED;
  if (access.status !== "organiser") return FORBIDDEN;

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

  // Only the owner's own row is visible here (RLS). A tournament owned by someone else looks like "not found".
  const { data: current, error: currentError } = await supabase
    .from("tournaments")
    .select("format")
    .eq("id", tournamentId)
    .eq("organiser_id", access.organiserId)
    .maybeSingle();
  if (currentError) return { status: "error", message: "The tournament could not be loaded. Try again." };
  if (!current) return { status: "error", message: "This tournament could not be found." };

  // Format is locked once entries exist (same rule as the Master Admin form).
  if (current.format !== parsed.data.format) {
    const { data: entries, error: entriesError } = await supabase.rpc("list_organiser_registrations", {
      p_tournament_id: tournamentId,
      p_limit: 1,
      p_offset: 0,
    });
    if (entriesError) return { status: "error", message: "We could not check existing entries. Try again." };
    if ((entries ?? []).length > 0) {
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
    .eq("organiser_id", access.organiserId)
    .select("id");

  if (error) {
    const mapped = messageForOrganiserDbError(error.message, error.code);
    return mapped.field
      ? { status: "error", message: mapped.message, fieldErrors: { [mapped.field]: mapped.message }, values: keep(raw) }
      : { status: "error", message: mapped.message, values: keep(raw) };
  }
  if (!data || data.length === 0) return { status: "error", message: "This tournament could not be updated. It may have been removed." };

  revalidatePath("/organiser", "layout");
  return { status: "success", message: "Tournament saved." };
}
