// MOCK, TEST-ONLY in-memory model of the Milestone 5 admin RPCs and the admin table reads/writes.
//
// This is NOT the database. It lets the browser tests exercise the admin pages, server actions, exports and
// error states. Its rules mirror supabase/migrations/20261221113523 .. 20261221121200 (the Milestone 5 set). Correctness of those rules is verified ONLY by the real-PostgreSQL
// suite (tests/db/milestone-5-admin.test.ts). Never report results from this file as real-database results.
//
// Errors are returned the way PostgREST returns a RAISE: { code, message, details, hint }.

import { randomUUID } from "node:crypto";
import { adminRegistrationRows, adminRegistrationDetail, tournaments } from "./mock-registration.mjs";
import { currentOrganiserId } from "./mock-organiser.mjs";

const ADMIN_RPCS = new Set(["get_admin_dashboard_overview", "list_admin_registrations", "record_admin_audit_event", "current_organiser_id"]);
// Phase 3: the mock Master Admin's own organiser identity (mock data only, not a credential).
const MOCK_MASTER_ORGANISER_ID = "6b1c2d3e-4f50-4a61-8b72-9c83d4e5f601";
const EXPORT_ACTION = "registrations.exported";
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TOURNAMENT_STATUSES = ["draft", "upcoming", "live", "completed", "cancelled"];
const FORMATS = ["solo", "squad"];

/** @type {any[]} */ const auditRows = [];

export function resetAdminMock() {
  auditRows.length = 0;
}

/** TEST-ONLY: appends an audit row the way the database writes one (id and time are set here). */
export function pushAuditRow(row) {
  auditRows.push({ id: randomUUID(), created_at: new Date().toISOString(), ...row });
}

const isActiveAdmin = (profile) => profile?.role === "admin" && profile?.account_status === "active";

// ---- helpers --------------------------------------------------------------------------------------------

/** PostgREST filter value: "eq.abc" -> "abc". Returns null when the parameter is absent. */
function filterOf(url, column, op) {
  const raw = url.searchParams.get(column);
  if (!raw || !raw.startsWith(`${op}.`)) return null;
  return raw.slice(op.length + 1);
}

function orderOf(url) {
  const raw = url.searchParams.get("order");
  if (!raw) return null;
  const [column, dir] = raw.split(".");
  return { column, ascending: dir !== "desc" };
}

function rangeOf(req) {
  const m = /^(\d+)-(\d+)$/.exec(req.headers.range ?? "");
  return m ? { from: Number(m[1]), to: Number(m[2]) } : { from: 0, to: 999 };
}

function contentRange(from, count, total) {
  return count === 0 ? `*/${total}` : `${from}-${from + count - 1}/${total}`;
}

function compare(a, b) {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  return a < b ? -1 : 1;
}

function sortRows(rows, order) {
  if (!order) return rows;
  return [...rows].sort((x, y) => order.ascending ? compare(x[order.column], y[order.column]) : compare(y[order.column], x[order.column]));
}

// ---- RPCs -----------------------------------------------------------------------------------------------

function overview(profiles) {
  const t = [...tournaments.values()];
  const r = adminRegistrationRows(profiles);
  const players = [...profiles.values()].filter((p) => p.role === "player");
  const count = (rows, pred) => rows.filter(pred).length;
  return {
    tournaments: {
      total: t.length,
      draft: count(t, (x) => x.status === "draft"),
      upcoming: count(t, (x) => x.status === "upcoming"),
      live: count(t, (x) => x.status === "live"),
      completed: count(t, (x) => x.status === "completed"),
      cancelled: count(t, (x) => x.status === "cancelled"),
    },
    registrations: {
      total: r.length,
      submitted: count(r, (x) => x.registration_status === "submitted"),
      confirmed: count(r, (x) => x.registration_status === "confirmed"),
      rejected: count(r, (x) => x.registration_status === "rejected"),
      withdrawn: count(r, (x) => x.registration_status === "withdrawn"),
      solo: count(r, (x) => x.registration_format === "solo"),
      squad: count(r, (x) => x.registration_format === "squad"),
    },
    players: {
      total: players.length,
      active: count(players, (x) => x.account_status === "active"),
      suspended: count(players, (x) => x.account_status === "suspended"),
    },
  };
}

function listRegistrations(body, profiles) {
  const search = (body.p_search ?? "").toLowerCase();
  const rows = adminRegistrationRows(profiles)
    .filter((r) => !body.p_tournament_id || r.tournament_id === body.p_tournament_id)
    .filter((r) => !body.p_format || r.registration_format === body.p_format)
    .filter((r) => !body.p_status || r.registration_status === body.p_status)
    .filter((r) => !search || [r.player_name, r.free_fire_ign, r.free_fire_uid, r.public_player_id, r.team_name]
      .some((v) => (v ?? "").toLowerCase().includes(search)));
  const offset = body.p_offset ?? 0;
  return rows.slice(offset, offset + (body.p_limit ?? 50));
}

/**
 * Handles an admin RPC. Returns true when it answered the request. Non-admins get ADMIN_REQUIRED (42501),
 * the same refusal the database gives.
 */
export function handleAdminRpc(name, body, caller, { res, sendJson, profiles }) {
  if (!ADMIN_RPCS.has(name)) return false;
  if (!isActiveAdmin(profiles.get(caller.id))) {
    sendJson(res, 400, { code: "42501", message: "ADMIN_REQUIRED", details: null, hint: null });
    return true;
  }
  if (name === "current_organiser_id") {
    sendJson(res, 200, MOCK_MASTER_ORGANISER_ID);
    return true;
  }
  if (name === "get_admin_dashboard_overview") {
    sendJson(res, 200, overview(profiles));
    return true;
  }
  if (name === "list_admin_registrations") {
    sendJson(res, 200, listRegistrations(body, profiles));
    return true;
  }
  // record_admin_audit_event: only the registration export is recorded by the app (see the M5 follow-up migration).
  const action = String(body.p_action ?? "").trim();
  if (action !== EXPORT_ACTION) {
    sendJson(res, 400, { code: "22023", message: "INVALID_AUDIT_ACTION", details: null, hint: null });
    return true;
  }
  const id = randomUUID();
  auditRows.push({
    id, actor_id: caller.id, action, target_type: String(body.p_target_type ?? "").trim(),
    target_id: body.p_target_id ?? null, details: body.p_details ?? {}, created_at: new Date().toISOString(),
  });
  sendJson(res, 200, id);
  return true;
}

// ---- admin table reads and writes --------------------------------------------------------------------------

function validateTournament(input, excludeId = null) {
  const err = (message) => ({ code: "P0001", message, details: null, hint: null });
  if (!input.title || input.title.trim().length < 3 || input.title.trim().length > 80) return err("tournaments_title_check");
  if (!SLUG.test(input.slug ?? "")) return err("tournaments_slug_format");
  if (!TOURNAMENT_STATUSES.includes(input.status)) return err("invalid input value for enum tournament_status");
  if (!FORMATS.includes(input.format)) return err("invalid input value for enum tournament_format");
  if (input.game !== "free_fire") return err("tournaments_game_check");
  if (input.entry_fee_type !== "free") return err("tournaments_entry_fee_check");
  if (input.starts_at && input.ends_at && Date.parse(input.ends_at) <= Date.parse(input.starts_at)) {
    return err("new row for relation \"tournaments\" violates check constraint \"tournaments_dates_order\"");
  }
  if (input.registration_deadline && input.starts_at && Date.parse(input.registration_deadline) > Date.parse(input.starts_at)) {
    return err("new row for relation \"tournaments\" violates check constraint \"tournaments_deadline_before_start\"");
  }
  const clash = [...tournaments.values()].find((t) => t.slug === input.slug && t.id !== excludeId);
  if (clash) return { code: "23505", message: 'duplicate key value violates unique constraint "tournaments_slug_key"', details: null, hint: null };
  return null;
}

/**
 * Handles admin-only table access. Returns true when it answered. Callers that are not active admins fall
 * through to the public handlers (which never return drafts or audit rows).
 */
export function handleAdminTable({ req, res, url, table, method, body, single, caller, profiles, sendJson }) {
  if (!isActiveAdmin(profiles.get(caller.id))) return false;
  const withRange = (rows) => {
    const { from, to } = rangeOf(req);
    const page = rows.slice(from, to + 1);
    return { page, header: contentRange(from, page.length, rows.length) };
  };
  const wantsCount = /count=exact/.test(req.headers.prefer ?? "");

  if (table === "tournaments" && method === "GET") {
    let rows = [...tournaments.values()];
    const id = filterOf(url, "id", "eq");
    if (id) rows = rows.filter((t) => t.id === id);
    const status = filterOf(url, "status", "eq");
    if (status) rows = rows.filter((t) => t.status === status);
    const format = filterOf(url, "format", "eq");
    if (format) rows = rows.filter((t) => t.format === format);
    const or = url.searchParams.get("or");
    if (or) {
      const needle = (or.match(/\*(.*?)\*/)?.[1] ?? "").toLowerCase();
      rows = rows.filter((t) => t.title.toLowerCase().includes(needle) || t.slug.includes(needle));
    }
    rows = sortRows(rows, orderOf(url));
    const { page, header } = withRange(rows);
    if (wantsCount) res.setHeader("content-range", header);
    if (single) sendJson(res, page.length ? 200 : 406, page[0] ?? { message: "no rows" });
    else sendJson(res, 200, page);
    return true;
  }

  if (table === "tournaments" && method === "POST") {
    const input = { ...body };
    const failure = validateTournament(input);
    if (failure) {
      sendJson(res, failure.code === "23505" ? 409 : 400, failure);
      return true;
    }
    // Phase 3: every tournament needs an owner. The Master Admin's owner is their own organiser identity.
    const owner = currentOrganiserId(profiles, caller.id);
    if (!owner) {
      sendJson(res, 400, { code: "23502", message: "TOURNAMENT_OWNER_REQUIRED", details: null, hint: null });
      return true;
    }
    const row = {
      id: randomUUID(), title: input.title, slug: input.slug, game: input.game, format: input.format, status: input.status,
      starts_at: input.starts_at ?? null, ends_at: input.ends_at ?? null, registration_deadline: input.registration_deadline ?? null,
      entry_fee_type: input.entry_fee_type, is_demo: false, organiser_id: owner, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    tournaments.set(row.id, row);
    // MOCK: stands in for the audit_admin_tournament_change trigger, which writes the row in the database.
    auditRows.push({ id: randomUUID(), actor_id: caller.id, action: "tournament.created", target_type: "tournament", target_id: row.id,
      details: { slug: row.slug, status: row.status, format: row.format }, created_at: new Date().toISOString() });
    sendJson(res, 201, single ? { id: row.id } : [{ id: row.id }]);
    return true;
  }

  if (table === "tournaments" && method === "PATCH") {
    const id = filterOf(url, "id", "eq");
    const current = id ? tournaments.get(id) : null;
    if (!current) {
      sendJson(res, 200, []);
      return true;
    }
    const next = { ...current, ...body, updated_at: new Date().toISOString() };
    const failure = validateTournament(next, id);
    if (failure) {
      sendJson(res, failure.code === "23505" ? 409 : 400, failure);
      return true;
    }
    tournaments.set(id, next);
    auditRows.push({ id: randomUUID(), actor_id: caller.id, action: next.status !== current.status ? "tournament.status_changed" : "tournament.updated",
      target_type: "tournament", target_id: id, details: { old_status: current.status, new_status: next.status }, created_at: new Date().toISOString() });
    sendJson(res, 200, [{ id }]);
    return true;
  }

  if (table === "admin_audit_logs" && method === "GET") {
    let rows = [...auditRows];
    const action = filterOf(url, "action", "ilike");
    if (action) rows = rows.filter((r) => r.action.toLowerCase().includes(action.replace(/[*%]/g, "").toLowerCase()));
    const targetType = filterOf(url, "target_type", "eq");
    if (targetType) rows = rows.filter((r) => r.target_type === targetType);
    const from = filterOf(url, "created_at", "gte");
    if (from) rows = rows.filter((r) => r.created_at >= from);
    const to = filterOf(url, "created_at", "lt");
    if (to) rows = rows.filter((r) => r.created_at < to);
    rows = [...rows].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    const { page, header } = withRange(rows);
    if (wantsCount) res.setHeader("content-range", header);
    sendJson(res, 200, page);
    return true;
  }

  if (table === "registrations" && method === "GET") {
    const id = filterOf(url, "id", "eq");
    const row = id ? adminRegistrationDetail(id, profiles) : null;
    if (!single) sendJson(res, 200, row ? [row] : []);
    else if (row) sendJson(res, 200, row);
    else sendJson(res, 406, { message: "no rows" });
    return true;
  }

  return false;
}

