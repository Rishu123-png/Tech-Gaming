// MOCK, TEST-ONLY in-memory model of the Milestone 4 / Round 13 registration RPCs.
//
// This is NOT the database. It exists so the browser tests can exercise the app's own UI, server
// actions and error handling. Its rules mirror the DB rules in supabase/migrations/20261221101031,
// 20261221101054 and 20261221101131 as they stand at this commit. Correctness of those rules is
// verified ONLY by the real-PostgreSQL suite (tests/db). Never report results from this file as
// real-database results.
//
// Error codes are returned the way PostgREST returns a RAISE: { code: "P0001", message: "<CODE>" }.

import { randomUUID } from "node:crypto";

const SQUAD_SIZE = 4;
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** @type {Map<string, any>} */ export const tournaments = new Map();
/** @type {Map<string, any>} */ const registrations = new Map(); // id -> row
/** @type {Map<string, any>} */ const teams = new Map(); // id -> { id, name, leader_id, created_at }
/** @type {Map<string, Set<string>>} */ const teamMembers = new Map(); // team id -> Set(user id)
/** @type {Map<string, any>} */ const invitations = new Map(); // id -> row
/** @type {Map<string, Set<string>>} */ const consents = new Map(); // `${tid}|${teamId}` -> Set(user id)
/** @type {Map<string, any>} */ const withdrawalRequests = new Map(); // id -> request row (Round 14 shape)
/** @type {Map<string, Map<string, {decision: string, decided_at: string}>>} */ const withdrawalDecisions = new Map(); // request id -> Map(user id -> decision)

const deadlineOpen = (t) => t.status === "upcoming" && t.registration_deadline && Date.now() < Date.parse(t.registration_deadline);

/** Seeds one published tournament for each format, for test setup. Returns the rows. */
export function seedTournaments() {
  tournaments.clear();
  const base = { is_demo: false, starts_at: "2027-01-10T10:00:00Z", ends_at: "2027-01-12T10:00:00Z" };
  const rows = [
    { id: "00000000-0000-4000-8000-00000000a001", slug: "mock-solo-open", title: "MOCK Solo Cup", format: "solo", status: "upcoming", registration_deadline: new Date(Date.now() + 7 * 864e5).toISOString() },
    { id: "00000000-0000-4000-8000-00000000a002", slug: "mock-squad-open", title: "MOCK Squad Clash", format: "squad", status: "upcoming", registration_deadline: new Date(Date.now() + 7 * 864e5).toISOString() },
    { id: "00000000-0000-4000-8000-00000000a003", slug: "mock-solo-closed", title: "MOCK Closed Cup", format: "solo", status: "upcoming", registration_deadline: new Date(Date.now() - 864e5).toISOString() },
  ];
  for (const r of rows) tournaments.set(r.id, { ...base, ...r });
  return rows;
}

/** TEST-ONLY standings fixtures, keyed `${tournamentId}|${format}`. Empty unless a test sets them. */
const standingsFixtures = new Map();

/** Test hook: sets the rows the public standings RPC returns for one tournament and format. */
export function setStandingsFixture({ tournament_id, format, rows }) {
  standingsFixtures.set(`${tournament_id}|${format}`, rows);
  return { ok: true };
}

/** Mirrors get_public_standings: public, no caller needed, unknown tournament or format gives []. */
export function getPublicStandingsMock(body) {
  return standingsFixtures.get(`${body.p_tournament_id}|${body.p_format}`) ?? [];
}

export function resetRegistrations() {
  registrations.clear(); teams.clear(); teamMembers.clear(); invitations.clear(); consents.clear();
  withdrawalRequests.clear(); withdrawalDecisions.clear();
  standingsFixtures.clear();
  seedTournaments();
}

function publicTournament(t) {
  // Same columns the app reads. No slot or capacity field exists in the schema.
  return { id: t.id, slug: t.slug, title: t.title, format: t.format, status: t.status, starts_at: t.starts_at, ends_at: t.ends_at, registration_deadline: t.registration_deadline };
}

/** Public tournament rows for the list and detail pages (non-draft, non-demo). */
export function listTournamentsForPublic() {
  return [...tournaments.values()].filter((t) => t.status !== "draft" && !t.is_demo).map(publicTournament);
}

/** Returns the public row for one id, or null, as getPublicTournament expects. */
export function getTournamentForPublic(id) {
  const t = tournaments.get(id);
  return t && t.status !== "draft" && !t.is_demo ? publicTournament(t) : null;
}

function rosterOf(teamId, profiles) {
  return [...(teamMembers.get(teamId) ?? [])].map((uid) => {
    const p = profiles.get(uid);
    const team = teams.get(teamId);
    return { public_id: p.public_id, free_fire_ign: p.free_fire_ign, role: team.leader_id === uid ? "leader" : "member" };
  }).sort((a, b) => a.public_id.localeCompare(b.public_id));
}

/** get_my_registrations(): the caller's own entries, with roster and a DB-side withdrawal flag. */
export function myRegistrations(callerId, profiles) {
  return [...registrations.values()]
    .filter((r) => r.player_id === callerId || (r.team_id && teamMembers.get(r.team_id)?.has(callerId)))
    .map((r) => {
      const t = tournaments.get(r.tournament_id);
      const isLeaderOrSolo = r.format === "solo" ? r.player_id === callerId : teams.get(r.team_id)?.leader_id === callerId;
      return {
        id: r.id, tournament_id: r.tournament_id, format: r.format, status: r.status, created_at: r.created_at,
        tournament_title: t.title, registration_deadline: t.registration_deadline,
        team_id: r.team_id, team_name: r.team_id ? teams.get(r.team_id).name : null,
        // MOCK: mirrors the Round 14 DB rule. Squad entries leave only through four-member consent.
        can_withdraw: r.format === "solo" && r.status === "submitted" && isLeaderOrSolo && deadlineOpen(t),
        roster: r.roster,
      };
    }).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** get_my_squads(): squads the caller belongs to. Invitations are listed for the leader only. */
export function mySquads(callerId, profiles) {
  return [...teamMembers.entries()].filter(([, set]) => set.has(callerId)).map(([teamId]) => {
    const team = teams.get(teamId);
    const isLeader = team.leader_id === callerId;
    return {
      team_id: teamId, name: team.name, role: isLeader ? "leader" : "member",
      members: rosterOf(teamId, profiles),
      invitations: isLeader ? [...invitations.values()].filter((i) => i.team_id === teamId && i.status === "pending" && Date.now() - Date.parse(i.created_at) < INVITE_TTL_MS).map((i) => ({ invitation_id: i.id, public_id: i.target_public_id })) : [],
    };
  });
}

/** list_my_squad_invitations(): pending, unexpired invitations addressed to the caller. */
export function myInvitations(callerId, profiles) {
  return [...invitations.values()].filter((i) => i.target_id === callerId && i.status === "pending" && Date.now() - Date.parse(i.created_at) < INVITE_TTL_MS)
    // Same shape as list_my_squad_invitations() in migration 20261221101031: id, team, leader Player ID, created_at.
    .map((i) => ({ invitation_id: i.id, team_name: teams.get(i.team_id).name, leader_public_id: profiles.get(teams.get(i.team_id).leader_id)?.public_id ?? null, created_at: i.created_at }));
}

function fail(res, sendJson, code) {
  return sendJson(res, 400, { code: "P0001", message: code, details: null, hint: null });
}

// ---- Round 14 / 15: four-member withdrawal consent (MOCK) -------------------------------------------
// Mirrors supabase/migrations/20261221101206 in check order and error codes. It is not the database.

const WITHDRAWAL_TTL_MS = 72 * 60 * 60 * 1000;

function decisionsFor(requestId) {
  if (!withdrawalDecisions.has(requestId)) withdrawalDecisions.set(requestId, new Map());
  return withdrawalDecisions.get(requestId);
}

function openRequestFor(registrationId) {
  const now = Date.now();
  return [...withdrawalRequests.values()].find((q) => q.registration_id === registrationId && q.status === "pending" && Date.parse(q.expires_at) > now);
}

/** Closes stale pending requests for an entry, as request_squad_withdrawal does before it checks for an open one. */
function closeExpiredFor(registrationId) {
  const now = Date.now();
  for (const q of withdrawalRequests.values()) {
    if (q.registration_id === registrationId && q.status === "pending" && Date.parse(q.expires_at) <= now) {
      q.status = "expired"; q.resolved_at = new Date(now).toISOString();
    }
  }
}

/**
 * list_my_withdrawal_requests(): requests for entries the caller is a registered member of. Decisions show
 * Player IDs only. can_respond is the database's own answer, not a client guess.
 */
export function myWithdrawalRequests(callerId, profiles) {
  return [...withdrawalRequests.values()]
    .filter((q) => registrations.get(q.registration_id)?.member_ids?.includes(callerId))
    .map((q) => {
      const r = registrations.get(q.registration_id);
      const t = tournaments.get(q.tournament_id);
      const team = teams.get(q.team_id);
      const decs = decisionsFor(q.id);
      const open = q.status === "pending" && Date.parse(q.expires_at) > Date.now();
      const canRespond = open && t.status === "upcoming" && deadlineOpen(t) && !decs.has(callerId);
      return {
        request_id: q.id, registration_id: q.registration_id, tournament_id: q.tournament_id, team_id: q.team_id,
        team_name: team.name, tournament_title: t.title, status: q.status, created_at: q.created_at, expires_at: q.expires_at,
        is_leader: team.leader_id === callerId, can_respond: Boolean(canRespond),
        decisions: r.member_ids.map((uid) => ({ public_id: profiles.get(uid).public_id, decision: decs.get(uid)?.decision ?? null }))
          .sort((a, b) => a.public_id.localeCompare(b.public_id)),
      };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** TEST-ONLY: make every pending request look expired, as if its 72 hours had passed. */
export function expireWithdrawalRequests() {
  const past = new Date(Date.now() - 60 * 1000).toISOString();
  for (const q of withdrawalRequests.values()) if (q.status === "pending") q.expires_at = past;
  return { ok: true };
}

/**
 * TEST-ONLY: a squad of four, every member consented, and the squad registered in one tournament.
 * Returns the ids the browser tests need. The leader must be one of the four.
 */
export function seedRegisteredSquad(input, profiles) {
  const t = tournaments.get(input.tournament_id);
  const members = [...new Set(input.member_ids ?? [])];
  if (!t || t.format !== "squad" || members.length !== SQUAD_SIZE || !members.includes(input.leader_id)) return null;
  const teamId = randomUUID();
  teams.set(teamId, { id: teamId, name: input.name ?? "MOCK Squad", leader_id: input.leader_id, created_at: new Date().toISOString() });
  teamMembers.set(teamId, new Set(members));
  consents.set(`${t.id}|${teamId}`, new Set(members));
  const regId = randomUUID();
  registrations.set(regId, {
    id: regId, tournament_id: t.id, format: "squad", status: "submitted", player_id: null, team_id: teamId,
    created_at: new Date().toISOString(), roster: rosterOf(teamId, profiles), member_ids: members,
  });
  return { team_id: teamId, registration_id: regId };
}

function handleWithdrawalRpc(name, body, caller, ctx) {
  const { res, sendJson, profiles } = ctx;
  const sendOk = (value) => { sendJson(res, 200, value); return true; };
  const err = (code) => { fail(res, sendJson, code); return true; };
  const profile = profiles.get(caller.id);

  if (name === "request_squad_withdrawal") {
    const r = registrations.get(body.p_registration_id);
    const team = r && r.format === "squad" ? teams.get(r.team_id) : null;
    if (!team || team.leader_id !== caller.id) return err("REGISTRATION_NOT_FOUND");
    if (!profile || profile.account_status !== "active") return err("ACCOUNT_NOT_ACTIVE");
    if (r.status === "withdrawn") return err("ALREADY_WITHDRAWN");
    if (r.status !== "submitted") return err("REGISTRATION_NOT_AVAILABLE");
    const t = tournaments.get(r.tournament_id);
    if (t.status !== "upcoming" || !deadlineOpen(t)) return err("WITHDRAWAL_CLOSED");
    closeExpiredFor(r.id);
    if (openRequestFor(r.id)) return err("WITHDRAWAL_REQUEST_PENDING");
    const now = Date.now();
    const cap = now + WITHDRAWAL_TTL_MS;
    const expires = Math.min(cap, Date.parse(t.registration_deadline));
    const id = randomUUID();
    withdrawalRequests.set(id, {
      id, registration_id: r.id, tournament_id: r.tournament_id, team_id: r.team_id, requested_by: caller.id,
      status: "pending", created_at: new Date(now).toISOString(), expires_at: new Date(expires).toISOString(), resolved_at: null,
    });
    return sendOk(id);
  }

  if (name === "respond_to_withdrawal_request") {
    const q = withdrawalRequests.get(body.p_request_id);
    const r = q ? registrations.get(q.registration_id) : null;
    // Only a registered member who is still on the team may answer. Others get the same answer as a missing request.
    if (!q || !r.member_ids.includes(caller.id) || !teamMembers.get(r.team_id)?.has(caller.id)) return err("WITHDRAWAL_REQUEST_NOT_FOUND");
    if (!profile || profile.account_status !== "active") return err("ACCOUNT_NOT_ACTIVE");
    if (q.status !== "pending") return err("WITHDRAWAL_REQUEST_CLOSED");
    const decs = decisionsFor(q.id);
    if (decs.has(caller.id)) return err("WITHDRAWAL_ALREADY_DECIDED");
    if (Date.parse(q.expires_at) <= Date.now()) return err("WITHDRAWAL_REQUEST_EXPIRED");
    if (r.status === "withdrawn") return err("ALREADY_WITHDRAWN");
    if (r.status !== "submitted") return err("REGISTRATION_NOT_AVAILABLE");
    const t = tournaments.get(r.tournament_id);
    if (t.status !== "upcoming" || !deadlineOpen(t)) return err("WITHDRAWAL_CLOSED");
    const decision = body.p_approve ? "approve" : "decline";
    decs.set(caller.id, { decision, decided_at: new Date().toISOString() });
    if (!body.p_approve) {
      q.status = "cancelled"; q.resolved_at = new Date().toISOString();
      return sendOk("cancelled");
    }
    const approvals = [...decs.values()].filter((d) => d.decision === "approve").length;
    if (approvals < r.member_ids.length) return sendOk("pending");
    q.status = "completed"; q.resolved_at = new Date().toISOString();
    r.status = "withdrawn";
    return sendOk("completed");
  }

  if (name === "list_my_withdrawal_requests") return sendOk(myWithdrawalRequests(caller.id, profiles));
  return false;
}

/**
 * Handles one registration RPC. Returns true when the name is handled here.
 * `ctx` supplies sendJson, profiles (Map id -> profile row) and the caller.
 */
export function handleRegistrationRpc(name, body, caller, ctx) {
  if (name === "request_squad_withdrawal" || name === "respond_to_withdrawal_request" || name === "list_my_withdrawal_requests") {
    return handleWithdrawalRpc(name, body, caller, ctx);
  }
  const { res, sendJson, profiles } = ctx;
  const profile = profiles.get(caller.id);
  const eligible = () => {
    if (!profile || profile.account_status !== "active") return "ACCOUNT_NOT_ACTIVE";
    if (!profile.onboarding_completed_at) return "ONBOARDING_INCOMPLETE";
    if (!caller.email_confirmed_at) return "EMAIL_NOT_VERIFIED";
    if (!profile.player_name) return "PLAYER_NAME_REQUIRED";
    if (!profile.free_fire_ign) return "IGN_REQUIRED";
    if (!profile.free_fire_uid) return "UID_REQUIRED";
    if (!profile.instagram_username && !profile.kick_username) return "SOCIAL_HANDLE_REQUIRED";
    return null;
  };
  const sendOk = (value) => { sendJson(res, 200, value); return true; };
  const err = (code) => { fail(res, sendJson, code); return true; };
  // invite_to_squad answers 200 with a status, like the database wrapper (Round 21).
  const sendStatus = (status, invitationId) => { sendJson(res, 200, invitationId ? { status, invitation_id: invitationId } : { status }); return true; };

  if (name === "register_solo") {
    const t = tournaments.get(body.p_tournament_id);
    if (!t) return err("REGISTRATION_NOT_AVAILABLE");
    if (t.format !== "solo") return err("REGISTRATION_NOT_AVAILABLE");
    if (t.status !== "upcoming" || !t.registration_deadline || !deadlineOpen(t)) return err("REGISTRATION_CLOSED");
    const bad = eligible();
    if (bad) return err(bad);
    const active = [...registrations.values()].find((r) => r.tournament_id === t.id && r.player_id === caller.id);
    if (active) return err("ALREADY_REGISTERED");
    const id = randomUUID();
    registrations.set(id, {
      id, tournament_id: t.id, format: "solo", status: "submitted", player_id: caller.id, team_id: null,
      created_at: new Date().toISOString(),
      roster: [{ public_id: profile.public_id, free_fire_ign: profile.free_fire_ign, role: "solo" }],
    });
    return sendOk(id);
  }

  if (name === "withdraw_registration") {
    const r = registrations.get(body.p_registration_id);
    if (!r) return err("REGISTRATION_NOT_FOUND");
    if (r.player_id !== caller.id && teams.get(r.team_id)?.leader_id !== caller.id) return err("REGISTRATION_NOT_FOUND");
    if (!profile || profile.account_status !== "active") return err("ACCOUNT_NOT_ACTIVE");
    if (r.status === "withdrawn") return err("ALREADY_WITHDRAWN");
    // MOCK: the real RPC refuses squad entries here (Round 14).
    if (r.format === "squad") return err("SQUAD_WITHDRAWAL_REQUIRES_CONSENT");
    const t = tournaments.get(r.tournament_id);
    if (t.status !== "upcoming" || !deadlineOpen(t)) return err("WITHDRAWAL_CLOSED");
    r.status = "withdrawn";
    return sendOk(null);
  }

  if (name === "create_squad") {
    const bad = eligible();
    if (bad) return err(bad);
    const n = String(body.p_name ?? "").trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,30}[A-Za-z0-9]$/.test(n)) return err("SQUAD_NAME_INVALID");
    if ([...teams.values()].some((t) => t.name.toLowerCase() === n.toLowerCase())) return err("SQUAD_NAME_TAKEN");
    const id = randomUUID();
    teams.set(id, { id, name: n, leader_id: caller.id, created_at: new Date().toISOString() });
    teamMembers.set(id, new Set([caller.id]));
    return sendOk(id);
  }

  if (name === "invite_to_squad") {
    const team = teams.get(body.p_team_id);
    if (!team || team.leader_id !== caller.id) return sendStatus("TEAM_NOT_FOUND");
    if (teamMembers.get(team.id).size >= SQUAD_SIZE) return sendStatus("SQUAD_FULL");
    const target = [...profiles.values()].find((p) => p.public_id === body.p_player_public_id);
    // Same status for unknown, ineligible, already-member and already-invited targets: no existence leak.
    // Matches the real invite_to_squad wrapper: a refusal is a 200 with a status, so the attempt is logged.
    if (!target || !target.free_fire_ign || target.account_status !== "active" || !target.onboarding_completed_at) return sendStatus("PLAYER_UNAVAILABLE");
    if (teamMembers.get(team.id).has(target.id)) return sendStatus("PLAYER_UNAVAILABLE");
    const live = [...invitations.values()].filter((i) => i.team_id === team.id && i.status === "pending" && Date.now() - Date.parse(i.created_at) < INVITE_TTL_MS);
    if (live.some((i) => i.target_id === target.id)) return sendStatus("PLAYER_UNAVAILABLE");
    if (live.length >= 3) return sendStatus("SQUAD_INVITATION_LIMIT");
    const id = randomUUID();
    invitations.set(id, { id, team_id: team.id, target_id: target.id, target_public_id: target.public_id, status: "pending", created_at: new Date().toISOString() });
    return sendStatus("OK", id);
  }

  if (name === "respond_to_squad_invitation") {
    const inv = invitations.get(body.p_invitation_id);
    if (!inv || inv.target_id !== caller.id) return err("INVITATION_NOT_FOUND");
    if (inv.status !== "pending") return err("INVITATION_NOT_FOUND");
    if (Date.now() - Date.parse(inv.created_at) >= INVITE_TTL_MS) return err("INVITATION_EXPIRED");
    if (body.p_accept) {
      const bad = eligible();
      if (bad) return err(bad);
      if (teamMembers.get(inv.team_id).size >= SQUAD_SIZE) return err("SQUAD_FULL");
      teamMembers.get(inv.team_id).add(caller.id);
      inv.status = "accepted";
    } else {
      inv.status = "declined";
    }
    return sendOk(null);
  }

  if (name === "list_my_squad_invitations") return sendOk(myInvitations(caller.id, profiles));

  if (name === "get_my_registrations") return sendOk(myRegistrations(caller.id, profiles));
  if (name === "get_my_squads") return sendOk(mySquads(caller.id, profiles));

  if (name === "register_squad") {
    const t = tournaments.get(body.p_tournament_id);
    const team = teams.get(body.p_team_id);
    if (!t || t.format !== "squad") return err("REGISTRATION_NOT_AVAILABLE");
    if (t.status !== "upcoming" || !deadlineOpen(t)) return err("REGISTRATION_CLOSED");
    if (!team || team.leader_id !== caller.id) return err("TEAM_NOT_FOUND");
    if (teamMembers.get(team.id).size !== SQUAD_SIZE) return err("SQUAD_NOT_FULL");
    // Round 13 target: every roster member must pass the same eligibility checks. The DB reports the
    // reason as detail (L4). The mock returns the code only, which is what Round 13 keeps in the UI.
    for (const uid of teamMembers.get(team.id)) {
      const p = profiles.get(uid);
      const u = ctx.users.get(uid);
      if (!p || p.account_status !== "active" || !p.onboarding_completed_at || !u?.email_confirmed_at || !p.player_name || !p.free_fire_ign || !p.free_fire_uid || (!p.instagram_username && !p.kick_username)) return err("ROSTER_NOT_ELIGIBLE");
    }
    const key = `${t.id}|${team.id}`;
    const members = [...teamMembers.get(team.id)];
    const agreed = consents.get(key) ?? new Set();
    if (!members.every((m) => agreed.has(m))) return err("ROSTER_CONSENT_REQUIRED");
    if ([...registrations.values()].some((r) => r.tournament_id === t.id && r.team_id === team.id && r.status === "submitted")) return err("ALREADY_REGISTERED");
    const id = randomUUID();
    registrations.set(id, {
      id, tournament_id: t.id, format: "squad", status: "submitted", player_id: null, team_id: team.id,
      created_at: new Date().toISOString(), roster: rosterOf(team.id, profiles),
      member_ids: [...teamMembers.get(team.id)],
    });
    return sendOk(id);
  }

  if (name === "grant_squad_registration_consent" || name === "revoke_squad_registration_consent") {
    const t = tournaments.get(body.p_tournament_id);
    if (!t || !teamMembers.get(body.p_team_id)?.has(caller.id)) return err("TEAM_NOT_FOUND");
    if (!deadlineOpen(t)) return err("REGISTRATION_CLOSED");
    const key = `${t.id}|${body.p_team_id}`;
    const set = consents.get(key) ?? new Set();
    if (name.startsWith("grant")) set.add(caller.id); else set.delete(caller.id);
    consents.set(key, set);
    return sendOk(null);
  }

  if (name === "get_squad_consent_status") {
    const t = tournaments.get(body.p_tournament_id);
    const team = teams.get(body.p_team_id);
    if (!t || !team || !teamMembers.get(team.id)?.has(caller.id)) return sendOk(null);
    const agreed = consents.get(`${t.id}|${team.id}`) ?? new Set();
    const registered = [...registrations.values()].some((r) => r.tournament_id === t.id && r.team_id === team.id && r.status === "submitted");
    return sendOk({
      tournament_id: t.id, team_id: team.id, team_name: team.name, is_leader: team.leader_id === caller.id,
      window_open: deadlineOpen(t), registered,
      members: rosterOf(team.id, profiles).map((m) => ({ ...m, consented: [...teamMembers.get(team.id)].some((uid) => profiles.get(uid).public_id === m.public_id && agreed.has(uid)) })),
    });
  }

  return false;
}

// ---- MOCK admin views (Milestone 5). Shapes mirror list_admin_registrations and the admin detail read. ----

/** RPC-shaped rows for every registration, newest first. */
export function adminRegistrationRows(profiles) {
  return [...registrations.values()]
    .map((r) => adminRowOf(r, profiles))
    .sort((a, b) => (a.registered_at < b.registered_at ? 1 : -1));
}

function adminRowOf(r, profiles) {
  const t = tournaments.get(r.tournament_id);
  const team = r.team_id ? teams.get(r.team_id) : null;
  const p = profiles.get(team ? team.leader_id : r.player_id);
  return {
    registration_id: r.id,
    tournament_id: r.tournament_id,
    tournament_title: t?.title ?? "",
    tournament_slug: t?.slug ?? "",
    tournament_status: t?.status ?? "upcoming",
    registration_format: r.format,
    registration_status: r.status,
    registered_at: r.created_at,
    public_player_id: p?.public_id ?? null,
    player_name: p?.player_name ?? null,
    free_fire_ign: p?.free_fire_ign ?? null,
    free_fire_uid: p?.free_fire_uid ?? null,
    instagram_username: p?.instagram_username ?? null,
    kick_username: p?.kick_username ?? null,
    team_id: r.team_id ?? null,
    team_name: team?.name ?? null,
    team_name_snapshot: team?.name ?? null,
  };
}

/** Detail shape for the admin registration page (the embedded selects of getAdminRegistration). */
export function adminRegistrationDetail(id, profiles) {
  const r = registrations.get(id);
  if (!r) return null;
  const t = tournaments.get(r.tournament_id);
  const team = r.team_id ? teams.get(r.team_id) : null;
  const p = profiles.get(team ? team.leader_id : r.player_id);
  return {
    id: r.id,
    tournament_id: r.tournament_id,
    format: r.format,
    status: r.status,
    created_at: r.created_at,
    updated_at: r.created_at,
    team_id: r.team_id ?? null,
    team_name_snapshot: team?.name ?? null,
    public_player_id_snapshot: p?.public_id ?? null,
    ign_snapshot: p?.free_fire_ign ?? null,
    uid_snapshot: p?.free_fire_uid ?? null,
    tournament: t ? { title: t.title, slug: t.slug, status: t.status } : null,
    player: p ? { player_name: p.player_name, public_id: p.public_id, free_fire_ign: p.free_fire_ign, free_fire_uid: p.free_fire_uid, instagram_username: p.instagram_username, kick_username: p.kick_username } : null,
    team: team ? { name: team.name } : null,
  };
}
