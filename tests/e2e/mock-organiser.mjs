// MOCK, TEST-ONLY in-memory model of the Milestone 5 Phase 3 organiser and ownership rules.
//
// This is NOT the database. It lets the browser tests exercise the organiser pages, the Master Admin organiser
// management, legacy ownership assignment and the cross-organiser denials. Its rules mirror
// supabase/migrations/20261221130000 .. 20261221130200. The real rules are verified ONLY by the PostgreSQL suite
// (tests/db/m5-phase3-roles.test.ts). Never report results from this file as real-database results.
//
// Errors are returned the way PostgREST returns a RAISE: { code, message, details, hint }.

import { randomUUID } from "node:crypto";
import { adminRegistrationRows, tournaments } from "./mock-registration.mjs";
import { pushAuditRow } from "./mock-admin.mjs";

/** @type {Map<string, {id: string, profile_id: string, display_name: string, status: string, created_at: string, status_changed_at: string}>} */
export const organisers = new Map();

export function resetOrganiserMock() {
  organisers.clear();
}

const now = () => new Date().toISOString();

/** Mirrors public.profiles.role and account_status for the caller. */
const profileOf = (profiles, id) => (id ? profiles.get(id) : undefined);
const isActiveAdmin = (profiles, id) => {
  const p = profileOf(profiles, id);
  return p?.role === "admin" && p?.account_status === "active";
};

/** Mirrors public.current_organiser_id(): the ACTIVE organiser row of an active organiser/admin profile, else null. */
export function currentOrganiserId(profiles, callerId) {
  const p = profileOf(profiles, callerId);
  if (!p || p.account_status !== "active" || (p.role !== "organiser" && p.role !== "admin")) return null;
  const row = [...organisers.values()].find((o) => o.profile_id === callerId);
  return row && row.status === "active" ? row.id : null;
}

/**
 * Test-only: the approval the Master Admin performs (or the owner's designation for the Master Admin). Called by the
 * seeding endpoints so a seeded organiser looks exactly like one the real RPC created.
 */
export function registerOrganiser({ profileId, displayName, profiles }) {
  const created = now();
  const row = { id: randomUUID(), profile_id: profileId, display_name: displayName, status: "active", created_at: created, status_changed_at: created };
  organisers.set(row.id, row);
  const p = profiles.get(profileId);
  if (p && p.role === "player") p.role = "organiser";
  return row;
}

/** Test-only: a tournament owned by an organiser (as created through the organiser form). */
export function seedOwnedTournament({ organiserId, title, slug, format = "solo", status = "upcoming" }) {
  const id = randomUUID();
  const row = {
    id, title, slug, format, status, game: "Free Fire", entry_fee_type: "free", is_demo: false,
    organiser_id: organiserId,
    starts_at: "2027-02-10T10:00:00Z", ends_at: "2027-02-12T10:00:00Z", registration_deadline: new Date(Date.now() + 7 * 864e5).toISOString(),
    created_at: now(), updated_at: now(),
  };
  tournaments.set(id, row);
  return row;
}

function fail(res, sendJson, code, message) {
  // SQLSTATE mapping mirrors the migrations: 42501 for denial, 22023 for invalid input, 23505 for conflicts, P0002 for missing.
  const sqlstate = { ADMIN_REQUIRED: "42501", ORGANISER_REQUIRED: "42501", SELF_ORGANISER_NOT_ALLOWED: "42501", MASTER_ADMIN_IDENTITY: "42501",
    TOURNAMENT_ALREADY_OWNED: "23505", PROFILE_NOT_FOUND: "P0002", ORGANISER_NOT_FOUND: "P0002", TOURNAMENT_NOT_FOUND: "P0002" }[message] ?? "22023";
  sendJson(res, 400, { code: sqlstate, message, details: null, hint: null });
  return true;
}

/** RPCs. Returns true when the RPC was handled. */
export function handleOrganiserRpc(name, body, caller, { res, sendJson, profiles, users }) {
  const callerId = caller.id;
  const emailVerified = (id) => Boolean(users.get(id)?.email_confirmed_at);

  if (name === "current_organiser_id") {
    sendJson(res, 200, currentOrganiserId(profiles, callerId));
    return true;
  }

  if (name === "admin_create_organiser") {
    if (!isActiveAdmin(profiles, callerId)) return fail(res, sendJson, "ADMIN_REQUIRED", "ADMIN_REQUIRED");
    const profileId = body.p_profile_id;
    if (!profileId) return fail(res, sendJson, "PROFILE_REQUIRED", "PROFILE_REQUIRED");
    if (profileId === callerId) return fail(res, sendJson, "SELF_ORGANISER_NOT_ALLOWED", "SELF_ORGANISER_NOT_ALLOWED");
    const p = profileOf(profiles, profileId);
    if (!p) return fail(res, sendJson, "PROFILE_NOT_FOUND", "PROFILE_NOT_FOUND");
    if (p.role !== "player") return fail(res, sendJson, "PROFILE_NOT_ELIGIBLE", "PROFILE_NOT_ELIGIBLE");
    if (p.account_status !== "active") return fail(res, sendJson, "PROFILE_NOT_ACTIVE", "PROFILE_NOT_ACTIVE");
    if (!emailVerified(profileId)) return fail(res, sendJson, "PROFILE_NOT_VERIFIED", "PROFILE_NOT_VERIFIED");
    const name = String(body.p_display_name ?? "").trim();
    const row = registerOrganiser({ profileId, displayName: name, profiles });
    pushAuditRow({ actor_id: callerId, action: "organiser.created", target_type: "organiser", target_id: row.id, details: { profile_id: profileId, display_name: name } });
    sendJson(res, 200, row.id);
    return true;
  }

  if (name === "admin_set_organiser_status") {
    if (!isActiveAdmin(profiles, callerId)) return fail(res, sendJson, "ADMIN_REQUIRED", "ADMIN_REQUIRED");
    if (!["active", "suspended"].includes(body.p_status)) return fail(res, sendJson, "INVALID_STATUS", "INVALID_STATUS");
    const row = organisers.get(body.p_organiser_id);
    if (!row) return fail(res, sendJson, "ORGANISER_NOT_FOUND", "ORGANISER_NOT_FOUND");
    if (row.status === "removed") return fail(res, sendJson, "ORGANISER_REMOVED", "ORGANISER_REMOVED");
    if (row.status !== body.p_status) {
      const previous = row.status;
      row.status = body.p_status;
      row.status_changed_at = now();
      pushAuditRow({ actor_id: callerId, action: body.p_status === "suspended" ? "organiser.suspended" : "organiser.reinstated",
        target_type: "organiser", target_id: row.id, details: { previous_status: previous, new_status: body.p_status } });
    }
    sendJson(res, 200, null);
    return true;
  }

  if (name === "admin_remove_organiser") {
    if (!isActiveAdmin(profiles, callerId)) return fail(res, sendJson, "ADMIN_REQUIRED", "ADMIN_REQUIRED");
    const row = organisers.get(body.p_organiser_id);
    if (!row) return fail(res, sendJson, "ORGANISER_NOT_FOUND", "ORGANISER_NOT_FOUND");
    if (row.status === "removed") return sendJson(res, 200, null), true;
    const p = profileOf(profiles, row.profile_id);
    if (p?.role === "admin") return fail(res, sendJson, "MASTER_ADMIN_IDENTITY", "MASTER_ADMIN_IDENTITY");
    const previous = row.status;
    row.status = "removed";
    row.status_changed_at = now();
    if (p && p.role === "organiser") p.role = "player";
    pushAuditRow({ actor_id: callerId, action: "organiser.removed", target_type: "organiser", target_id: row.id, details: { profile_id: row.profile_id, previous_status: previous } });
    sendJson(res, 200, null);
    return true;
  }

  if (name === "admin_assign_tournament_owner") {
    if (!isActiveAdmin(profiles, callerId)) return fail(res, sendJson, "ADMIN_REQUIRED", "ADMIN_REQUIRED");
    if (!body.p_tournament_id || !body.p_organiser_id) return fail(res, sendJson, "OWNER_ASSIGNMENT_INCOMPLETE", "OWNER_ASSIGNMENT_INCOMPLETE");
    const t = tournaments.get(body.p_tournament_id);
    if (!t) return fail(res, sendJson, "TOURNAMENT_NOT_FOUND", "TOURNAMENT_NOT_FOUND");
    if (t.organiser_id) return fail(res, sendJson, "TOURNAMENT_ALREADY_OWNED", "TOURNAMENT_ALREADY_OWNED");
    const org = organisers.get(body.p_organiser_id);
    if (!org) return fail(res, sendJson, "ORGANISER_NOT_FOUND", "ORGANISER_NOT_FOUND");
    if (org.status !== "active") return fail(res, sendJson, "ORGANISER_NOT_ACTIVE", "ORGANISER_NOT_ACTIVE");
    t.organiser_id = org.id;
    t.updated_at = now();
    pushAuditRow({ actor_id: callerId, action: "tournament.owner_assigned", target_type: "tournament", target_id: t.id,
      details: { organiser_id: org.id, previous_organiser_id: null, source: "legacy_assignment" } });
    sendJson(res, 200, null);
    return true;
  }

  if (name === "list_organiser_registrations") {
    const tid = body.p_tournament_id;
    const t = tid ? tournaments.get(tid) : null;
    const admin = isActiveAdmin(profiles, callerId);
    const mine = t && t.organiser_id && t.organiser_id === currentOrganiserId(profiles, callerId);
    if (!tid || !(admin || mine)) return fail(res, sendJson, "ORGANISER_REQUIRED", "ORGANISER_REQUIRED");
    const limit = body.p_limit ?? 50;
    const offset = body.p_offset ?? 0;
    const rows = adminRegistrationRows(profiles)
      .filter((r) => r.tournament_id === tid)
      .slice(offset, offset + limit)
      .map((r) => ({
        registration_id: r.registration_id,
        registration_format: r.registration_format,
        registration_status: r.registration_status,
        registered_at: r.registered_at,
        public_player_id: r.public_player_id,
        player_name: r.player_name,
        free_fire_ign: r.free_fire_ign,
        free_fire_uid: r.free_fire_uid,
        team_name: r.team_name,
      }));
    sendJson(res, 200, rows);
    return true;
  }

  return false;
}

/**
 * Table reads and writes for organiser-scoped rows. Returns true when handled. Otherwise the caller falls through to
 * the Master Admin table handler (admin callers) or the existing public handlers (players).
 */
export function handleOrganiserTable({ res, url, table, method, body, single, caller, profiles, sendJson }) {
  const callerId = caller.id;
  const admin = isActiveAdmin(profiles, callerId);
  const myOrganiser = currentOrganiserId(profiles, callerId);
  const eq = (col) => {
    const raw = url.searchParams.get(col);
    return raw && raw.startsWith("eq.") ? raw.slice(3) : null;
  };
  const isNull = (col) => url.searchParams.get(col) === "is.null";

  // Organiser identities: the Master Admin sees all; an organiser sees only their own row.
  if (table === "organisers" && method === "GET") {
    let rows = [...organisers.values()];
    if (!admin) rows = rows.filter((o) => o.profile_id === callerId);
    const id = eq("id");
    if (id) rows = rows.filter((o) => o.id === id);
    rows = rows.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    const shaped = rows.map((o) => ({ ...o }));
    if (single) return sendJson(res, shaped.length ? 200 : 406, shaped[0] ?? { message: "no rows" }), true;
    sendJson(res, 200, shaped);
    return true;
  }

  // Profiles: only the Master Admin may look up another player (public ID or a list of ids). Everyone else keeps the
  // existing own-row rule in mock-supabase.
  if (table === "profiles" && method === "GET" && admin) {
    const publicId = eq("public_id");
    const inRaw = url.searchParams.get("id");
    const ids = inRaw && inRaw.startsWith("in.(") ? inRaw.slice(4, -1).split(",") : null;
    let rows = [...profiles.values()];
    if (publicId) rows = rows.filter((p) => p.public_id === publicId);
    if (ids) rows = rows.filter((p) => ids.includes(p.id));
    if (!publicId && !ids) return false;
    const shaped = rows.map((p) => ({ id: p.id, public_id: p.public_id, player_name: p.player_name }));
    if (single) return sendJson(res, shaped.length ? 200 : 406, shaped[0] ?? { message: "no rows" }), true;
    sendJson(res, 200, shaped);
    return true;
  }

  if (table !== "tournaments") return false;

  if (method === "GET") {
    if (!admin && !myOrganiser) return false; // players: existing public rules
    if (!admin) {
      // Organiser: only tournaments whose organiser_id is their own (mirrors tournaments_organiser_select).
      let rows = [...tournaments.values()].filter((t) => t.organiser_id === myOrganiser);
      const id = eq("id");
      if (id) rows = rows.filter((t) => t.id === id);
      const owner = eq("organiser_id");
      if (owner) rows = rows.filter((t) => t.organiser_id === owner);
      if (single) return sendJson(res, rows.length ? 200 : 406, rows[0] ?? { message: "no rows" }), true;
      sendJson(res, 200, rows);
      return true;
    }
    // Master Admin: owner filters only (legacy panel uses organiser_id IS NULL). Everything else is the admin handler.
    if (!url.searchParams.has("organiser_id")) return false;
    let rows = [...tournaments.values()];
    if (isNull("organiser_id")) rows = rows.filter((t) => !t.organiser_id);
    else if (eq("organiser_id")) rows = rows.filter((t) => t.organiser_id === eq("organiser_id"));
    const id = eq("id");
    if (id) rows = rows.filter((t) => t.id === id);
    rows = rows.map((t) => ({ ...t })).sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
    sendJson(res, 200, rows.map((t) => ({ id: t.id, title: t.title, slug: t.slug, status: t.status, format: t.format, entry_fee_type: t.entry_fee_type, starts_at: t.starts_at, organiser_id: t.organiser_id ?? null })));
    return true;
  }

  if (method === "POST" && !admin) {
    // Organiser create: the owner is taken from the database identity, never from the body (RLS insert check).
    if (!myOrganiser) return fail(res, sendJson, "ADMIN_REQUIRED", "new row violates row-level security policy for table \"tournaments\""), true;
    if (body.organiser_id && body.organiser_id !== myOrganiser) {
      sendJson(res, 403, { code: "42501", message: "new row violates row-level security policy for table \"tournaments\"", details: null, hint: null });
      return true;
    }
    const row = {
      id: randomUUID(), title: body.title, slug: body.slug, game: body.game, format: body.format, status: body.status,
      starts_at: body.starts_at ?? null, ends_at: body.ends_at ?? null, registration_deadline: body.registration_deadline ?? null,
      entry_fee_type: body.entry_fee_type, is_demo: false, organiser_id: myOrganiser, created_at: now(), updated_at: now(),
    };
    if ([...tournaments.values()].some((t) => t.slug === row.slug)) {
      sendJson(res, 409, { code: "23505", message: "duplicate key value violates unique constraint \"tournaments_slug_key\"", details: null, hint: null });
      return true;
    }
    tournaments.set(row.id, row);
    pushAuditRow({ actor_id: callerId, action: "tournament.created", target_type: "tournament", target_id: row.id,
      details: { slug: row.slug, format: row.format, status: row.status, organiser_id: myOrganiser, actor_role: "organiser" } });
    sendJson(res, 201, single ? { id: row.id } : [{ id: row.id }]);
    return true;
  }

  if (method === "PATCH" && !admin) {
    // Organiser update: only a tournament they own. Any other row matches nothing (RLS), so the app reports not found.
    const id = eq("id");
    const owner = eq("organiser_id");
    const current = id ? tournaments.get(id) : null;
    if (!current || !myOrganiser || current.organiser_id !== myOrganiser || (owner && owner !== myOrganiser)) {
      sendJson(res, 200, []);
      return true;
    }
    if (body.organiser_id && body.organiser_id !== current.organiser_id) {
      sendJson(res, 403, { code: "42501", message: "TOURNAMENT_OWNER_LOCKED", details: null, hint: null });
      return true;
    }
    const next = { ...current, ...body, organiser_id: current.organiser_id, updated_at: now() };
    tournaments.set(id, next);
    pushAuditRow({ actor_id: callerId, action: next.status !== current.status ? "tournament.status_changed" : "tournament.updated",
      target_type: "tournament", target_id: id, details: { old_status: current.status, new_status: next.status, organiser_id: current.organiser_id, actor_role: "organiser" } });
    sendJson(res, 200, [{ id }]);
    return true;
  }

  return false;
}
