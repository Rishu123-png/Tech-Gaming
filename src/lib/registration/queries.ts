import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SupabaseNotConfiguredError } from "@/lib/supabase/env";
import { parseWithdrawalRequests } from "./withdrawal";
import type {
  WithdrawalRequest,
  MySquad,
  MySquadInvitation,
  MyRegistration,
  PublicTournament,
  SquadConsentStatus,
} from "./types";

/**
 * Read-side data for the registration pages. Every call uses the signed-in player's own JWT
 * (createSupabaseServerClient), so RLS and the RPCs decide what is visible. No service role.
 * Results are either data or a typed failure; pages render an explicit error state for failures.
 */

export type LoadResult<T> = { ok: true; data: T } | { ok: false; reason: "not-configured" | "unavailable" };

const TOURNAMENT_COLUMNS = "id, slug, title, format, status, starts_at, ends_at, registration_deadline";

async function withClient<T>(run: (supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>) => Promise<LoadResult<T>>): Promise<LoadResult<T>> {
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch (err) {
    if (err instanceof SupabaseNotConfiguredError) return { ok: false, reason: "not-configured" };
    throw err;
  }
  try {
    return await run(supabase);
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

/** Real tournaments only: never drafts, never seeded demo rows. Slots are not stored and are not returned. */
export async function listPublicTournaments(): Promise<LoadResult<PublicTournament[]>> {
  return withClient(async (supabase) => {
    const { data, error } = await supabase
      .from("tournaments")
      .select(TOURNAMENT_COLUMNS)
      .neq("status", "draft")
      .eq("is_demo", false)
      .order("starts_at", { ascending: true, nullsFirst: false })
      .limit(100);
    if (error) return { ok: false, reason: "unavailable" };
    return { ok: true, data: (data ?? []) as PublicTournament[] };
  });
}

export async function getPublicTournament(id: string): Promise<LoadResult<PublicTournament | null>> {
  return withClient(async (supabase) => {
    const { data, error } = await supabase
      .from("tournaments")
      .select(TOURNAMENT_COLUMNS)
      .eq("id", id)
      .neq("status", "draft")
      .eq("is_demo", false)
      .maybeSingle();
    if (error) return { ok: false, reason: "unavailable" };
    return { ok: true, data: (data as PublicTournament | null) ?? null };
  });
}

export async function getMyRegistrations(): Promise<LoadResult<MyRegistration[]>> {
  return withClient(async (supabase) => {
    const { data, error } = await supabase.rpc("get_my_registrations");
    if (error) return { ok: false, reason: "unavailable" };
    return { ok: true, data: (data ?? []) as MyRegistration[] };
  });
}

export async function getMySquads(): Promise<LoadResult<MySquad[]>> {
  return withClient(async (supabase) => {
    const { data, error } = await supabase.rpc("get_my_squads");
    if (error) return { ok: false, reason: "unavailable" };
    return { ok: true, data: (data ?? []) as MySquad[] };
  });
}

export async function getMySquadInvitations(): Promise<LoadResult<MySquadInvitation[]>> {
  return withClient(async (supabase) => {
    const { data, error } = await supabase.rpc("list_my_squad_invitations");
    if (error) return { ok: false, reason: "unavailable" };
    return { ok: true, data: (data ?? []) as MySquadInvitation[] };
  });
}

/** Consent status for one squad in one tournament. Members only; null for anyone else. */
export async function getSquadConsentStatus(tournamentId: string, teamId: string): Promise<LoadResult<SquadConsentStatus | null>> {
  return withClient(async (supabase) => {
    const { data, error } = await supabase.rpc("get_squad_consent_status", {
      p_tournament_id: tournamentId,
      p_team_id: teamId,
    });
    if (error) return { ok: false, reason: "unavailable" };
    return { ok: true, data: (data as SquadConsentStatus | null) ?? null };
  });
}

/**
 * Withdrawal requests for entries the caller is registered in. Rows that fail the shape check make the
 * whole load fail, so the page shows an error instead of a partial or guessed list.
 */
export async function getMyWithdrawalRequests(): Promise<LoadResult<WithdrawalRequest[]>> {
  return withClient(async (supabase) => {
    const { data, error } = await supabase.rpc("list_my_withdrawal_requests");
    if (error) return { ok: false, reason: "unavailable" };
    const parsed = parseWithdrawalRequests(data);
    if (!parsed.ok) return { ok: false, reason: "unavailable" };
    return { ok: true, data: parsed.data };
  });
}
