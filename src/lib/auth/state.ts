import "server-only";
import { connection } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/** The signed-in player's private profile, as returned under RLS (own row only). */
export interface PlayerProfile {
  id: string;
  public_id: string;
  role: "player" | "organiser" | "admin";
  account_status: "active" | "suspended";
  player_name: string | null;
  free_fire_ign: string | null;
  free_fire_uid: string | null;
  instagram_username: string | null;
  kick_username: string | null;
  onboarding_completed_at: string | null;
  created_at: string;
}

export type PlayerState =
  | { status: "not-configured" }
  | { status: "signed-out" }
  | { status: "unverified"; email: string }
  | { status: "onboarding"; email: string; profile: PlayerProfile }
  | { status: "suspended"; email: string; profile: PlayerProfile }
  | { status: "ready"; email: string; profile: PlayerProfile }
  | { status: "profile-missing"; email: string }
  | { status: "unavailable" };

const PROFILE_COLUMNS =
  "id, public_id, role, account_status, player_name, free_fire_ign, free_fire_uid, instagram_username, kick_username, onboarding_completed_at, created_at";

/**
 * Resolves who is asking and what they may access. This is the authoritative server-side check
 * for dashboard routes. It uses the verified user from Supabase Auth, not a cookie decoded locally.
 */
export async function getPlayerState(): Promise<PlayerState> {
  // Opt this render out of static prerendering: account state must never be frozen at build time.
  await connection();
  if (!isSupabaseConfigured()) return { status: "not-configured" };

  const supabase = await createSupabaseServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  const user = userError ? null : userData.user;
  if (!user) return { status: "signed-out" };

  const email = user.email ?? "";
  if (!user.email_confirmed_at) return { status: "unverified", email };

  const { data: profile, error } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", user.id)
    .maybeSingle();
  if (error) return { status: "unavailable" };
  if (!profile) return { status: "profile-missing", email };

  const typed = profile as PlayerProfile;
  if (typed.account_status === "suspended") return { status: "suspended", email, profile: typed };
  if (!typed.onboarding_completed_at) return { status: "onboarding", email, profile: typed };
  return { status: "ready", email, profile: typed };
}
