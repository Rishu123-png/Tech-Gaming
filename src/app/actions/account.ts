"use server";

import { redirect } from "next/navigation";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SupabaseNotConfiguredError } from "@/lib/supabase/env";
import {
  fieldErrorsFrom,
  formValues,
  profileSchema,
  setUidSchema,
  uidChangeSchema,
} from "@/lib/account/validation";
import { messageForDbError } from "@/lib/auth/messages";
import type { FormState } from "@/lib/auth/form-state";

const NOT_CONFIGURED: FormState = {
  status: "error",
  message: "Account services are not connected yet. The site owner needs to finish the Supabase setup.",
};

function keep(values: Record<string, string>) {
  return values;
}

/**
 * Updates the signed-in player's own editable fields.
 * The query is scoped to auth.uid(), and RLS plus column grants allow only the four editable columns.
 */
export async function updateProfileAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = formValues(formData);
  const parsed = profileSchema.safeParse(raw);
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

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { status: "error", message: "Your session has ended. Log in again to continue." };

  const { data, error } = await supabase
    .from("profiles")
    .update({
      player_name: parsed.data.player_name,
      free_fire_ign: parsed.data.free_fire_ign,
      instagram_username: parsed.data.instagram_username || null,
      kick_username: parsed.data.kick_username || null,
    })
    .eq("id", userData.user.id)
    .select("id");

  if (error) return { status: "error", message: messageForDbError(error.message), values: keep(raw) };
  if (!data || data.length === 0) {
    return { status: "error", message: "We could not save your changes. Verify your email and try again.", values: keep(raw) };
  }

  revalidatePath("/dashboard", "layout");
  return { status: "success", message: "Profile saved." };
}

/** One-time setup of the Free Fire UID. Later changes go through an approval request. */
export async function setInitialUidAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = formValues(formData);
  const parsed = setUidSchema.safeParse(raw);
  if (!parsed.success) return { status: "error", message: fieldErrorsFrom(parsed.error).free_fire_uid, fieldErrors: fieldErrorsFrom(parsed.error) };

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch (err) {
    if (err instanceof SupabaseNotConfiguredError) return NOT_CONFIGURED;
    throw err;
  }

  const { error } = await supabase.rpc("set_my_free_fire_uid", { p_uid: parsed.data.free_fire_uid });
  if (error) return { status: "error", message: messageForDbError(error.message) };

  revalidatePath("/dashboard", "layout");
  // Post-redirect-get: the form unmounts once the UID is shown read-only, so the confirmation travels in the URL.
  redirect("/dashboard/profile?uid=saved#uid");
}

/** Requests an admin-reviewed UID change. The current UID stays active until an admin approves it. */
export async function requestUidChangeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = formValues(formData);
  const parsed = uidChangeSchema.safeParse(raw);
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

  const { error } = await supabase.rpc("request_free_fire_uid_change", {
    p_uid: parsed.data.requested_uid,
    p_reason: parsed.data.reason || null,
  });
  if (error) {
    return { status: "error", message: messageForDbError(error.message), values: keep(raw), fieldErrors: error.message.includes("INVALID_UID") ? { requested_uid: "Free Fire UID must be 8 to 12 digits." } : undefined };
  }

  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/profile?uid=requested#uid");
}
