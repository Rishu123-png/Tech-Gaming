import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Private dashboard data for the signed-in player.
 * Every query runs with the player's own JWT, so RLS limits results to their rows.
 * The explicit `.eq` filters are a second layer and keep intent visible in the code.
 */

export interface AcceptanceRow {
  document_type: "terms" | "privacy";
  document_version: string;
  accepted_at: string;
}

export interface UidRequestRow {
  id: string;
  previous_uid: string | null;
  requested_uid: string;
  status: "pending" | "approved" | "rejected";
  reason: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface RegistrationRow {
  id: string;
  format: "solo" | "squad";
  status: string;
  created_at: string;
}

export interface SquadMembershipRow {
  team_id: string;
  role: "leader" | "member";
  joined_at: string;
  team_name: string | null;
}

export async function fetchAcceptances(userId: string): Promise<AcceptanceRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("terms_acceptances")
    .select("document_type, document_version, accepted_at")
    .eq("user_id", userId)
    .order("accepted_at", { ascending: true });
  if (error) return [];
  return (data ?? []) as AcceptanceRow[];
}

export async function fetchUidRequests(userId: string): Promise<UidRequestRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("uid_change_requests")
    .select("id, previous_uid, requested_uid, status, reason, created_at, reviewed_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) return [];
  return (data ?? []) as UidRequestRow[];
}

export async function fetchRegistrations(userId: string): Promise<RegistrationRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("registrations")
    .select("id, format, status, created_at")
    .eq("player_id", userId)
    .order("created_at", { ascending: false });
  if (error) return [];
  return (data ?? []) as RegistrationRow[];
}

export async function fetchSquadMemberships(userId: string): Promise<SquadMembershipRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("team_members")
    .select("team_id, role, joined_at, teams(name)")
    .eq("user_id", userId)
    .order("joined_at", { ascending: false });
  if (error || !data) return [];
  return data.map((row: { team_id: string; role: "leader" | "member"; joined_at: string; teams: { name: string } | { name: string }[] | null }) => ({
    team_id: row.team_id,
    role: row.role,
    joined_at: row.joined_at,
    team_name: Array.isArray(row.teams) ? row.teams[0]?.name ?? null : row.teams?.name ?? null,
  }));
}

/** Profile completion: four fields a player fills in to be ready for registration. */
export function profileCompletion(profile: {
  player_name: string | null;
  free_fire_ign: string | null;
  free_fire_uid: string | null;
  instagram_username: string | null;
  kick_username: string | null;
}) {
  const items = [
    { label: "Player name", done: Boolean(profile.player_name) },
    { label: "Free Fire IGN", done: Boolean(profile.free_fire_ign) },
    { label: "Free Fire UID", done: Boolean(profile.free_fire_uid) },
    { label: "Instagram or Kick", done: Boolean(profile.instagram_username || profile.kick_username) },
  ];
  const done = items.filter((i) => i.done).length;
  return { items, done, total: items.length, percent: Math.round((done / items.length) * 100) };
}
