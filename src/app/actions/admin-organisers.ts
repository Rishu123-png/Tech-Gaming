"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAdminAccess } from "@/lib/admin/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SupabaseNotConfiguredError } from "@/lib/supabase/env";

/**
 * Master Admin organiser management (Phase 3). Each action:
 *  1. checks the Master Admin gate on the server (getAdminAccess),
 *  2. calls a SECURITY DEFINER function that checks is_admin() again in the database and writes the audit row.
 * No action accepts a role. Organisers are created from an EXISTING, verified, active player account only.
 * Results are returned to the page through the query string (?notice= or ?error=) and never include secrets.
 */

const UUID = /^[0-9a-f-]{36}$/i;
const PUBLIC_ID = /^[A-Za-z0-9-]{3,40}$/;

function back(params: string): never {
  redirect(`/admin/organisers?${params}`);
}

function errorCode(message: string | undefined): string {
  const known = [
    "PROFILE_NOT_FOUND",
    "PROFILE_NOT_ELIGIBLE",
    "PROFILE_NOT_ACTIVE",
    "PROFILE_NOT_VERIFIED",
    "SELF_ORGANISER_NOT_ALLOWED",
    "ORGANISER_NOT_FOUND",
    "ORGANISER_REMOVED",
    "MASTER_ADMIN_IDENTITY",
    "INVALID_STATUS",
    "ADMIN_REQUIRED",
    "TOURNAMENT_ALREADY_OWNED",
    "TOURNAMENT_NOT_FOUND",
    "ORGANISER_NOT_ACTIVE",
    "OWNER_ASSIGNMENT_INCOMPLETE",
  ];
  const hit = known.find((k) => (message ?? "").includes(k));
  return hit ?? "UNEXPECTED";
}

type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;
type Guard = { ok: true; supabase: Supabase } | { ok: false; error: string };

async function guardAndClient(): Promise<Guard> {
  const access = await getAdminAccess();
  if (access.status === "not-configured") return { ok: false, error: "NOT_CONFIGURED" };
  if (access.status !== "admin") return { ok: false, error: "ADMIN_REQUIRED" };
  try {
    return { ok: true, supabase: await createSupabaseServerClient() };
  } catch (err) {
    if (err instanceof SupabaseNotConfiguredError) return { ok: false, error: "NOT_CONFIGURED" };
    throw err;
  }
}

export async function createOrganiserAction(formData: FormData): Promise<void> {
  const g = await guardAndClient();
  if (!g.ok) back(`error=${g.error}`);
  const publicId = String(formData.get("public_id") ?? "").trim();
  const displayName = String(formData.get("display_name") ?? "").trim();
  if (!PUBLIC_ID.test(publicId)) back("error=INVALID_PUBLIC_ID");
  if (displayName.length < 2 || displayName.length > 60) back("error=INVALID_NAME");

  const { data: profile, error: lookupError } = await g.supabase
    .from("profiles")
    .select("id")
    .eq("public_id", publicId)
    .maybeSingle();
  if (lookupError) back("error=UNEXPECTED");
  if (!profile) back("error=PROFILE_NOT_FOUND");

  const { error } = await g.supabase.rpc("admin_create_organiser", { p_profile_id: profile.id, p_display_name: displayName });
  if (error) back(`error=${errorCode(error.message)}`);

  revalidatePath("/admin/organisers");
  back("notice=created");
}

export async function setOrganiserStatusAction(formData: FormData): Promise<void> {
  const g = await guardAndClient();
  if (!g.ok) back(`error=${g.error}`);
  const organiserId = String(formData.get("organiser_id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!UUID.test(organiserId)) back("error=ORGANISER_NOT_FOUND");
  if (status !== "active" && status !== "suspended") back("error=INVALID_STATUS");

  const { error } = await g.supabase.rpc("admin_set_organiser_status", { p_organiser_id: organiserId, p_status: status });
  if (error) back(`error=${errorCode(error.message)}`);

  revalidatePath("/admin/organisers");
  back(status === "suspended" ? "notice=suspended" : "notice=reinstated");
}

export async function removeOrganiserAction(formData: FormData): Promise<void> {
  const g = await guardAndClient();
  if (!g.ok) back(`error=${g.error}`);
  const organiserId = String(formData.get("organiser_id") ?? "");
  if (!UUID.test(organiserId)) back("error=ORGANISER_NOT_FOUND");

  const { error } = await g.supabase.rpc("admin_remove_organiser", { p_organiser_id: organiserId });
  if (error) back(`error=${errorCode(error.message)}`);

  revalidatePath("/admin/organisers");
  back("notice=removed");
}

/**
 * Legacy ownership (Phase 3, Task 5): the Master Admin attaches an owner to a tournament that has none. The
 * database function refuses an already-owned tournament, an unknown or inactive organiser, and any non-admin caller.
 * The form must carry the explicit confirmation; the decision is still checked by the database, not trusted from here.
 */
export async function assignLegacyOwnerAction(formData: FormData): Promise<void> {
  const g = await guardAndClient();
  if (!g.ok) back(`error=${g.error}`);
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const organiserId = String(formData.get("organiser_id") ?? "");
  if (!UUID.test(tournamentId)) back("error=TOURNAMENT_NOT_FOUND");
  if (!UUID.test(organiserId)) back("error=ORGANISER_NOT_FOUND");
  if (formData.get("confirm_owner") !== "yes") back("error=OWNER_ASSIGNMENT_INCOMPLETE");

  const { error } = await g.supabase.rpc("admin_assign_tournament_owner", {
    p_tournament_id: tournamentId,
    p_organiser_id: organiserId,
  });
  if (error) back(`error=${errorCode(error.message)}`);

  revalidatePath("/admin/organisers");
  revalidatePath("/organiser", "layout");
  back("notice=owner_assigned");
}
