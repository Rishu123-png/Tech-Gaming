import "server-only";
import { getPlayerState } from "@/lib/auth/state";

/**
 * Admin gate for pages, server actions and route handlers.
 * Admin status comes from the signed-in profile (role = 'admin' and account_status = 'active'), the same rule
 * as public.is_admin(). Every admin RPC and RLS policy re-checks is_admin() in the database, so this gate is
 * for UX and early exit only; it is never the sole protection.
 */
export type AdminAccess =
  | { status: "admin"; displayName: string; publicId: string }
  | { status: "signed-out" }
  | { status: "unverified" }
  | { status: "onboarding" }
  | { status: "denied" }
  | { status: "not-configured" }
  | { status: "unavailable" };

export async function getAdminAccess(): Promise<AdminAccess> {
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
    case "ready":
      if (state.profile.role === "admin" && state.profile.account_status === "active") {
        return { status: "admin", displayName: state.profile.player_name ?? "Administrator", publicId: state.profile.public_id };
      }
      return { status: "denied" };
    case "suspended":
    case "profile-missing":
      return { status: "denied" };
    default:
      return { status: "unavailable" };
  }
}
