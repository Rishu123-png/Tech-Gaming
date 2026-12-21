import "server-only";
import { getPlayerState } from "@/lib/auth/state";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Organiser gate for pages, server actions and route handlers (Milestone 5, Phase 3).
 * Access needs: an active account, a database role of organiser or admin, and an ACTIVE organiser identity
 * (public.current_organiser_id(), which returns null for suspended or removed organisers). The database RLS
 * and the owner trigger re-check ownership on every write, so this gate is for early exit and UX only.
 */
export type OrganiserAccess =
  | { status: "organiser"; organiserId: string; displayName: string; isMasterAdmin: boolean }
  | { status: "signed-out" }
  | { status: "unverified" }
  | { status: "onboarding" }
  | { status: "denied" }
  | { status: "not-configured" }
  | { status: "unavailable" };

export async function getOrganiserAccess(): Promise<OrganiserAccess> {
  const state = await getPlayerState();
  switch (state.status) {
    case "signed-out":
      return { status: "signed-out" };
    case "unverified":
      return { status: "unverified" };
    case "onboarding":
      return { status: "onboarding" };
    case "not-configured":
      return { status: "not-configured" };
    case "ready": {
      const { profile } = state;
      if (profile.account_status !== "active" || (profile.role !== "organiser" && profile.role !== "admin")) {
        return { status: "denied" };
      }
      let supabase;
      try {
        supabase = await createSupabaseServerClient();
      } catch {
        return { status: "not-configured" };
      }
      const { data: organiserId, error } = await supabase.rpc("current_organiser_id");
      if (error) return { status: "unavailable" };
      if (typeof organiserId !== "string" || organiserId.length === 0) return { status: "denied" };
      const { data: row, error: rowError } = await supabase
        .from("organisers")
        .select("display_name")
        .eq("id", organiserId)
        .maybeSingle();
      if (rowError) return { status: "unavailable" };
      return {
        status: "organiser",
        organiserId,
        displayName: row?.display_name ?? "Organiser",
        isMasterAdmin: profile.role === "admin",
      };
    }
    case "suspended":
    case "profile-missing":
      return { status: "denied" };
    default:
      return { status: "unavailable" };
  }
}
