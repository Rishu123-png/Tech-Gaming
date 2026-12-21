import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SupabaseNotConfiguredError } from "@/lib/supabase/env";
import { parseStandings, type LeaderboardEntry, type LeaderboardMode } from "./types";

/**
 * Public standings for one tournament and format. The RPC is public (anon and signed-in callers get the
 * same data). A failure is reported as a typed result so the page can show an explicit error state. It is
 * never replaced with placeholder data.
 */
export type StandingsResult =
  | { ok: true; entries: LeaderboardEntry[] }
  | { ok: false; reason: "not-configured" | "unavailable" };

export async function getPublicStandings(tournamentId: string, format: LeaderboardMode): Promise<StandingsResult> {
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch (err) {
    if (err instanceof SupabaseNotConfiguredError) return { ok: false, reason: "not-configured" };
    throw err;
  }
  try {
    const { data, error } = await supabase.rpc("get_public_standings", { p_tournament_id: tournamentId, p_format: format });
    if (error) return { ok: false, reason: "unavailable" };
    const entries = parseStandings(data);
    if (!entries) return { ok: false, reason: "unavailable" };
    return { ok: true, entries };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}
