import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SupabaseNotConfiguredError } from "@/lib/supabase/env";
import { PAGE_SIZE, RPC_MAX_LIMIT, type RegistrationStatus, type TournamentFormat, type TournamentStatus } from "./constants";
import {
  istDayStartIso,
  istNextDayStartIso,
  pageOffset,
  safeFilterText,
  type AuditFilters,
  type RegistrationFilters,
  type TournamentFilters,
} from "./filters";

/**
 * Admin read queries. Each call uses the signed-in administrator's JWT, so RLS and the RPCs decide what is
 * visible. No service-role key is used anywhere in this codebase.
 * Failures return a typed result; pages render an explicit error state.
 */

export type AdminLoad<T> = { ok: true; data: T } | { ok: false; reason: "not-configured" | "forbidden" | "invalid" | "unavailable" };

type Client = Awaited<ReturnType<typeof createSupabaseServerClient>>;

async function withAdminClient<T>(run: (supabase: Client) => Promise<AdminLoad<T>>): Promise<AdminLoad<T>> {
  let supabase: Client;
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

/** Maps an RPC/PostgREST error to a page-level reason. Never returns the raw database message to the UI. */
function reasonFor(error: { code?: string; message?: string }): "forbidden" | "invalid" | "unavailable" {
  if (error.message?.includes("ADMIN_REQUIRED") || error.code === "42501") return "forbidden";
  if (error.code === "22023") return "invalid";
  return "unavailable";
}

// ---------- Overview ----------

export interface AdminOverview {
  tournaments: Record<"total" | "draft" | "upcoming" | "live" | "completed" | "cancelled", number>;
  registrations: Record<"total" | "submitted" | "confirmed" | "rejected" | "withdrawn" | "solo" | "squad", number>;
  players: Record<"total" | "active" | "suspended", number>;
}

function num(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export async function getAdminOverview(): Promise<AdminLoad<AdminOverview>> {
  return withAdminClient(async (supabase) => {
    const { data, error } = await supabase.rpc("get_admin_dashboard_overview");
    if (error) return { ok: false, reason: reasonFor(error) };
    const raw = (data ?? {}) as Record<string, Record<string, unknown>>;
    const pick = (group: string, keys: string[]) =>
      Object.fromEntries(keys.map((k) => [k, num(raw[group]?.[k])])) as never;
    return {
      ok: true,
      data: {
        tournaments: pick("tournaments", ["total", "draft", "upcoming", "live", "completed", "cancelled"]),
        registrations: pick("registrations", ["total", "submitted", "confirmed", "rejected", "withdrawn", "solo", "squad"]),
        players: pick("players", ["total", "active", "suspended"]),
      },
    };
  });
}

// ---------- Tournaments ----------

export interface AdminTournamentRow {
  id: string;
  title: string;
  slug: string;
  game: string;
  format: TournamentFormat;
  entry_fee_type: string;
  status: TournamentStatus;
  starts_at: string | null;
  ends_at: string | null;
  registration_deadline: string | null;
  created_at: string;
  updated_at: string;
  is_demo: boolean;
}

const TOURNAMENT_COLUMNS =
  "id, title, slug, game, format, entry_fee_type, status, starts_at, ends_at, registration_deadline, created_at, updated_at, is_demo";

export async function listAdminTournaments(f: TournamentFilters): Promise<AdminLoad<{ rows: AdminTournamentRow[]; total: number; pageSize: number }>> {
  return withAdminClient(async (supabase) => {
    let q = supabase.from("tournaments").select(TOURNAMENT_COLUMNS, { count: "exact" });
    if (f.search) q = q.or(`title.ilike.*${f.search}*,slug.ilike.*${f.search}*`);
    if (f.status) q = q.eq("status", f.status);
    if (f.format) q = q.eq("format", f.format);
    const offset = pageOffset(f.page);
    const { data, error, count } = await q
      .order(f.sort, { ascending: f.dir === "asc", nullsFirst: false })
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) return { ok: false, reason: reasonFor(error) };
    return { ok: true, data: { rows: (data ?? []) as AdminTournamentRow[], total: count ?? 0, pageSize: PAGE_SIZE } };
  });
}

export async function getAdminTournament(id: string): Promise<AdminLoad<AdminTournamentRow | null>> {
  return withAdminClient(async (supabase) => {
    const { data, error } = await supabase.from("tournaments").select(TOURNAMENT_COLUMNS).eq("id", id).maybeSingle();
    if (error) return { ok: false, reason: reasonFor(error) };
    return { ok: true, data: (data as AdminTournamentRow | null) ?? null };
  });
}

/** Most recent tournaments (real rows, by creation time). */
export async function listRecentTournaments(limit = 5): Promise<AdminLoad<AdminTournamentRow[]>> {
  return withAdminClient(async (supabase) => {
    const { data, error } = await supabase
      .from("tournaments")
      .select(TOURNAMENT_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) return { ok: false, reason: reasonFor(error) };
    return { ok: true, data: (data ?? []) as AdminTournamentRow[] };
  });
}

/** Tournament options for the registration filter. */
export async function listTournamentOptions(): Promise<AdminLoad<{ id: string; title: string; slug: string }[]>> {
  return withAdminClient(async (supabase) => {
    const { data, error } = await supabase
      .from("tournaments")
      .select("id, title, slug")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) return { ok: false, reason: reasonFor(error) };
    return { ok: true, data: (data ?? []) as { id: string; title: string; slug: string }[] };
  });
}

/** True when the tournament already has at least one registration (used to block format changes). */
export async function tournamentHasRegistrations(tournamentId: string): Promise<AdminLoad<boolean>> {
  return withAdminClient(async (supabase) => {
    const { data, error } = await supabase.rpc("list_admin_registrations", {
      p_tournament_id: tournamentId,
      p_format: null,
      p_status: null,
      p_search: null,
      p_limit: 1,
      p_offset: 0,
    });
    if (error) return { ok: false, reason: reasonFor(error) };
    return { ok: true, data: (data ?? []).length > 0 };
  });
}

// ---------- Registrations (RPC is the only list source) ----------

export interface AdminRegistrationRow {
  registration_id: string;
  tournament_id: string;
  tournament_title: string;
  tournament_slug: string;
  tournament_status: TournamentStatus;
  registration_format: TournamentFormat;
  registration_status: RegistrationStatus;
  registered_at: string;
  public_player_id: string | null;
  player_name: string | null;
  free_fire_ign: string | null;
  free_fire_uid: string | null;
  instagram_username: string | null;
  kick_username: string | null;
  team_id: string | null;
  team_name: string | null;
  team_name_snapshot: string | null;
}

export interface RegistrationPage {
  rows: AdminRegistrationRow[];
  hasNext: boolean;
  page: number;
  pageSize: number;
}

export function rpcArgs(f: RegistrationFilters, limit: number, offset: number) {
  return {
    p_tournament_id: f.tournamentId,
    p_format: f.format,
    p_status: f.status,
    p_search: f.search ? safeSearchForRpc(f.search) : null,
    p_limit: limit,
    p_offset: offset,
  };
}

/** The RPC matches free text with ILIKE; the search text is trimmed and length-limited upstream. */
function safeSearchForRpc(search: string): string {
  return search.slice(0, 80);
}

/** One page of registrations. Requests one extra row to learn whether a next page exists (the RPC has no total). */
export async function listAdminRegistrations(f: RegistrationFilters): Promise<AdminLoad<RegistrationPage>> {
  return withAdminClient(async (supabase) => {
    const offset = pageOffset(f.page);
    const { data, error } = await supabase.rpc("list_admin_registrations", rpcArgs(f, PAGE_SIZE + 1, offset));
    if (error) return { ok: false, reason: reasonFor(error) };
    const rows = (data ?? []) as AdminRegistrationRow[];
    return {
      ok: true,
      data: { rows: rows.slice(0, PAGE_SIZE), hasNext: rows.length > PAGE_SIZE, page: f.page, pageSize: PAGE_SIZE },
    };
  });
}

/** Most recent registrations for the overview. Same RPC, same ordering, a small limit. */
export async function listRecentRegistrations(limit = 5): Promise<AdminLoad<AdminRegistrationRow[]>> {
  return withAdminClient(async (supabase) => {
    const { data, error } = await supabase.rpc(
      "list_admin_registrations",
      rpcArgs({ tournamentId: null, format: null, status: null, search: "", page: 1 }, Math.min(limit, RPC_MAX_LIMIT), 0),
    );
    if (error) return { ok: false, reason: reasonFor(error) };
    return { ok: true, data: (data ?? []) as AdminRegistrationRow[] };
  });
}

/**
 * Every row that matches the filters, for export. Pages through the RPC in chunks of RPC_MAX_LIMIT.
 * Stops at `maxRows + 1` so the caller can refuse an export that is too large instead of truncating it.
 */
export async function fetchAllRegistrationsForExport(
  f: RegistrationFilters,
  maxRows: number,
): Promise<AdminLoad<{ rows: AdminRegistrationRow[]; exceeded: boolean }>> {
  return withAdminClient<{ rows: AdminRegistrationRow[]; exceeded: boolean }>(async (supabase) => {
    const all: AdminRegistrationRow[] = [];
    for (let offset = 0; ; offset += RPC_MAX_LIMIT) {
      const { data, error } = await supabase.rpc("list_admin_registrations", rpcArgs(f, RPC_MAX_LIMIT, offset));
      if (error) return { ok: false, reason: reasonFor(error) };
      const batch = (data ?? []) as AdminRegistrationRow[];
      all.push(...batch);
      if (all.length > maxRows) return { ok: true, data: { rows: all.slice(0, maxRows), exceeded: true } };
      if (batch.length < RPC_MAX_LIMIT) break;
    }
    return { ok: true, data: { rows: all, exceeded: false } };
  });
}

/**
 * Single registration for the detail page. The RPC has no lookup by id, so this reads the same fields
 * from the admin-readable tables (RLS: registrations_admin_select, profiles_admin_select, teams_admin_select).
 */
export interface AdminRegistrationDetail {
  id: string;
  tournament_id: string;
  format: TournamentFormat;
  status: RegistrationStatus;
  created_at: string;
  updated_at: string;
  team_id: string | null;
  team_name_snapshot: string | null;
  public_player_id_snapshot: string | null;
  ign_snapshot: string | null;
  uid_snapshot: string | null;
  tournament: { title: string; slug: string; status: TournamentStatus } | null;
  player: {
    player_name: string | null;
    public_id: string;
    free_fire_ign: string | null;
    free_fire_uid: string | null;
    instagram_username: string | null;
    kick_username: string | null;
  } | null;
  team: { name: string } | null;
}

export async function getAdminRegistration(id: string): Promise<AdminLoad<AdminRegistrationDetail | null>> {
  return withAdminClient(async (supabase) => {
    const { data, error } = await supabase
      .from("registrations")
      .select(
        `id, tournament_id, format, status, created_at, updated_at, team_id, team_name_snapshot,
         public_player_id_snapshot, ign_snapshot, uid_snapshot,
         tournament:tournaments(title, slug, status),
         player:profiles(player_name, public_id, free_fire_ign, free_fire_uid, instagram_username, kick_username),
         team:teams(name)`,
      )
      .eq("id", id)
      .maybeSingle();
    if (error) return { ok: false, reason: reasonFor(error) };
    return { ok: true, data: (data as unknown as AdminRegistrationDetail | null) ?? null };
  });
}

// ---------- Audit log (read-only) ----------

export interface AuditRow {
  id: string;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export async function listAuditLogs(f: AuditFilters): Promise<AdminLoad<{ rows: AuditRow[]; total: number; pageSize: number }>> {
  return withAdminClient(async (supabase) => {
    let q = supabase
      .from("admin_audit_logs")
      .select("id, actor_id, action, target_type, target_id, details, created_at", { count: "exact" });
    if (f.action) q = q.ilike("action", `%${safeFilterText(f.action, 100)}%`);
    if (f.targetType) q = q.eq("target_type", f.targetType);
    if (f.from) q = q.gte("created_at", istDayStartIso(f.from));
    if (f.to) q = q.lt("created_at", istNextDayStartIso(f.to));
    const offset = pageOffset(f.page);
    const { data, error, count } = await q
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) return { ok: false, reason: reasonFor(error) };
    return { ok: true, data: { rows: (data ?? []) as AuditRow[], total: count ?? 0, pageSize: PAGE_SIZE } };
  });
}
