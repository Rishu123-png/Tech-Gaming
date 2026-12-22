// TEST-ONLY stand-in for the Supabase Auth and REST endpoints used by the app.
//
// Purpose: exercise the application's own wiring end to end (server actions, cookie sessions,
// proxy and layout gates, redirects, dashboard rendering) without a live Supabase project.
// It does NOT verify Supabase behaviour or Row Level Security; those are covered by tests/db
// against real PostgreSQL. Never point production at this server.
//
// MOCK registration model (tests/e2e/mock-registration.mjs) covers the Milestone 4 / Round 13 RPCs
// and the tournament reads. It is an in-memory stand-in and is NOT the database.
//
// Endpoints mimic the GoTrue (/auth/v1) and PostgREST (/rest/v1) shapes that supabase-js expects.
// Verification and reset tokens are exposed at GET /__mailbox?email=... for the tests to read.

import { createServer } from "node:http";
import { handleAdminRpc, handleAdminTable, resetAdminMock } from "./mock-admin.mjs";
import { handleOrganiserRpc, handleOrganiserTable, organisers, registerOrganiser, resetOrganiserMock, seedOwnedTournament } from "./mock-organiser.mjs";
import { createHash, randomUUID, randomBytes } from "node:crypto";
import {
  expireWithdrawalRequests,
  getPublicStandingsMock,
  getTournamentForPublic,
  handleRegistrationRpc,
  setStandingsFixture,
  listTournamentsForPublic,
  resetRegistrations,
  seedRegisteredSquad,
  seedTournaments,
} from "./mock-registration.mjs";

const PORT = Number(process.env.MOCK_SUPABASE_PORT ?? 54321);

/** @type {Map<string, any>} */ const users = new Map(); // id -> user
/** @type {Map<string, any>} */ const profiles = new Map(); // id -> profile row
/** @type {Map<string, any[]>} */ const uidRequests = new Map(); // user id -> rows
/** @type {Map<string, any[]>} */ const acceptances = new Map();
/** Guardian requests (mirror of guardian_consents): profile id -> { token_hash, confirmed }. */
/** @type {Map<string, { token_hash: string, confirmed: boolean, guardian_email: string, send_count: number, last_sent_at: number, created_at: number }>} */ const guardianRequests = new Map();
const GUARDIAN_RESEND_COOLDOWN_MS = 10 * 60 * 1000;
const GUARDIAN_MAX_SENDS = 5;
const GUARDIAN_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;
/** @type {Map<string, any[]>} */ const mailbox = new Map(); // email -> [{type, token_hash}]
/** @type {Map<string, string>} */ const tokens = new Map(); // access token -> user id

// Mirrors the database rule: only PUBLISHED, current versions are accepted. Drafts never are.
// The published fixture is TEST-ONLY and is not legal text. Tests publish it with /__set-legal.
const PUBLISHED_TEST_VERSION = "test-legal-2026-12";
let legalPublished = false;
/** TEST-ONLY: the name of the next RPC to fail with a network-style error, or null. */
let failNextRpc = null;
const legalAccepts = (v) => legalPublished && v === PUBLISHED_TEST_VERSION;
function legalRows() {
  const drafts = [
    { document_type: "terms", version: "draft-2026-12", title: "DRAFT — Terms & Conditions (placeholder pending owner review)", status: "draft", is_current: false, published_at: null },
    { document_type: "privacy", version: "draft-2026-12", title: "DRAFT — Privacy Policy (placeholder pending owner review)", status: "draft", is_current: false, published_at: null },
  ];
  const published = legalPublished
    ? ["terms", "privacy"].map((t) => ({ document_type: t, version: PUBLISHED_TEST_VERSION, title: `TEST fixture: ${t} (not legal text)`, status: "published", is_current: true, published_at: "2026-12-01T00:00:00Z" }))
    : [];
  return [...drafts, ...published];
}
const pid = () => `TG-${String(Math.floor(Math.random() * 1_000_000)).padStart(6, "0")}`;

function jwtFor(userId) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const token = `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: userId, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })}.`;
  tokens.set(token, userId);
  return token;
}

function session(user) {
  const access = jwtFor(user.id);
  return {
    access_token: access,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: randomBytes(12).toString("hex"),
    user: publicUser(user),
  };
}

function publicUser(u) {
  return {
    id: u.id,
    aud: "authenticated",
    role: "authenticated",
    email: u.email,
    email_confirmed_at: u.email_confirmed_at,
    app_metadata: { provider: u.provider ?? "email", providers: [u.provider ?? "email"] },
    user_metadata: u.user_metadata,
    identities: [{ id: u.id, provider: u.provider ?? "email" }],
    created_at: u.created_at,
  };
}

function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

function authError(res, status, code, msg) {
  sendJson(res, status, { code: status, error_code: code, msg, message: msg });
}

function currentUser(req) {
  const h = req.headers.authorization ?? "";
  const token = h.replace(/^Bearer\s+/i, "");
  const id = tokens.get(token);
  return id ? users.get(id) : null;
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function matchEq(params, column) {
  const v = params.get(column);
  if (!v || !v.startsWith("eq.")) return null;
  return v.slice(3);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  const p = url.pathname;
  const body = req.method === "GET" || req.method === "HEAD" ? {} : await readBody(req);

  // ---- test helpers -------------------------------------------------------
  if (p === "/__mailbox") {
    return sendJson(res, 200, mailbox.get(url.searchParams.get("email") ?? "") ?? []);
  }
  if (p === "/__reset" && req.method === "POST") {
    users.clear(); profiles.clear(); uidRequests.clear(); acceptances.clear(); mailbox.clear(); tokens.clear(); guardianRequests.clear();
    legalPublished = false;
    failNextRpc = null;
    resetRegistrations();
    resetAdminMock();
    resetOrganiserMock();
    return sendJson(res, 200, { ok: true });
  }
  if (p === "/__set-legal" && req.method === "POST") {
    legalPublished = Boolean(body.published);
    return sendJson(res, 200, { published: legalPublished });
  }
  if (p === "/__seed-eligible" && req.method === "POST") {
    // TEST-ONLY: a verified, onboarded player who passes every registration eligibility check.
    // Sign-in works through the real login form with this password. The Player ID is returned for invitations.
    const id = randomUUID();
    const email = String(body.email ?? "").toLowerCase();
    const created = new Date().toISOString();
    users.set(id, { id, email, password: String(body.password ?? "Strong123"), email_confirmed_at: created, user_metadata: {}, created_at: created });
    const publicId = pid();
    profiles.set(id, {
      id, public_id: publicId, role: body.role ?? "player", account_status: body.account_status ?? "active",
      player_name: body.player_name ?? "Eligible Player", free_fire_ign: body.free_fire_ign ?? `Ign${publicId.slice(-4)}`,
      free_fire_uid: body.free_fire_uid ?? "1234567890", instagram_username: body.instagram_username ?? "eligible.ig", kick_username: null,
      date_of_birth: body.date_of_birth ?? "1999-04-12", onboarding_completed_at: body.onboarded === false ? null : created, created_at: created,
    });
    // TEST-ONLY: an under-18 applicant with a pending guardian request (what the real signup leaves behind).
    if (body.date_of_birth && body.guardian_email) {
      guardianRequests.set(id, { token_hash: String(body.guardian_token_hash ?? "h".repeat(64)), confirmed: Boolean(body.guardian_confirmed), guardian_email: String(body.guardian_email).toLowerCase(), send_count: Number(body.guardian_send_count ?? 1), last_sent_at: Date.now() - (Number(body.guardian_last_sent_minutes_ago ?? 0) * 60000), created_at: Date.now() });
    }
    if (body.role === "organiser" || body.role === "admin") {
      registerOrganiser({ profileId: id, displayName: body.organiser_name ?? body.player_name ?? "Organiser", profiles });
    }
    return sendJson(res, 200, { id, public_id: publicId, email });
  }
  if (p === "/__seed-owned-tournament" && req.method === "POST") {
    // TEST-ONLY: a tournament owned by the organiser of the given profile (created as the organiser form would).
    const owner = [...organisers.values()].find((o) => o.profile_id === body.organiser_profile_id);
    if (!owner) return sendJson(res, 404, { message: "no organiser for that profile" });
    const row = seedOwnedTournament({ organiserId: owner.id, title: body.title, slug: body.slug, format: body.format ?? "solo", status: body.status ?? "upcoming" });
    return sendJson(res, 200, { id: row.id, organiser_id: owner.id });
  }
  if (p === "/__seed-squad" && req.method === "POST") {
    // TEST-ONLY: a squad of four (leader included), every member consented, registered in a squad tournament.
    const out = seedRegisteredSquad(body, profiles);
    return out ? sendJson(res, 200, out) : sendJson(res, 400, { message: "seed refused" });
  }
  if (p === "/__expire-withdrawals" && req.method === "POST") {
    return sendJson(res, 200, expireWithdrawalRequests());
  }
  if (p === "/__fail-next-rpc" && req.method === "POST") {
    failNextRpc = String(body.name ?? "");
    return sendJson(res, 200, { ok: true });
  }
  if (p === "/__set-standings" && req.method === "POST") {
    return sendJson(res, 200, setStandingsFixture(body));
  }
  if (p === "/__seed-tournaments" && req.method === "POST") {
    return sendJson(res, 200, seedTournaments());
  }
  if (p === "/__seed-incomplete" && req.method === "POST") {
    // A Google-style account: verified, no onboarding metadata.
    const id = randomUUID();
    const user = { id, email: body.email, password: null, email_confirmed_at: new Date().toISOString(), user_metadata: { full_name: body.full_name ?? "" }, provider: "google", created_at: new Date().toISOString() };
    users.set(id, user);
    profiles.set(id, { id, public_id: pid(), role: "player", account_status: "active", player_name: null, free_fire_ign: null, free_fire_uid: null, instagram_username: null, kick_username: null, onboarding_completed_at: null, created_at: user.created_at });
    queueMail(user.email, "magiclink", id);
    // TEST-ONLY: a Google-style account whose onboarding date of birth is under 18 and whose guardian request exists.
    if (body.guardian_email) {
      guardianRequests.set(id, { token_hash: "h".repeat(64), confirmed: Boolean(body.guardian_confirmed), guardian_email: String(body.guardian_email).toLowerCase(), send_count: 1, last_sent_at: Date.now(), created_at: Date.now() });
    }
    return sendJson(res, 200, { id, token_hash: mailbox.get(user.email).at(-1).token_hash });
  }

  // ---- GoTrue ---------------------------------------------------------------
  if (p === "/auth/v1/signup" && req.method === "POST") {
    const email = String(body.email ?? "").toLowerCase();
    if ([...users.values()].some((u) => u.email === email)) {
      return sendJson(res, 200, { id: randomUUID(), identities: [] }); // obfuscated, like GoTrue
    }
    const id = randomUUID();
    const meta = body.data ?? {};
    const user = { id, email, password: body.password, email_confirmed_at: null, user_metadata: { ...meta }, created_at: new Date().toISOString() };
    users.set(id, user);
    // Mirror the database trigger: onboarding metadata must be valid, or the signup is refused.
    if (meta.tg_terms_version) {
      if (!legalAccepts(meta.tg_terms_version) || !legalAccepts(meta.tg_privacy_version)) {
        users.delete(id);
        return authError(res, 400, "unexpected_failure", "Database error saving new user: TERMS_VERSION_NOT_CURRENT");
      }
      const age = ageYears(meta.tg_date_of_birth);
      if (age < 13) { users.delete(id); return authError(res, 400, "unexpected_failure", "Database error saving new user: AGE_NOT_ELIGIBLE"); }
      if (age >= 13 && age < 18) {
        // Under 18: a guardian email and token hash are required; onboarding waits for the guardian's confirmation.
        if (!meta.tg_guardian_email || !meta.tg_guardian_token_hash) { users.delete(id); return authError(res, 400, "unexpected_failure", "Database error saving new user: GUARDIAN_CONSENT_REQUIRED"); }
        guardianRequests.set(id, { token_hash: meta.tg_guardian_token_hash, confirmed: false, guardian_email: String(meta.tg_guardian_email).toLowerCase(), send_count: 1, last_sent_at: Date.now(), created_at: Date.now() });
      }
    }
    const pendingGuardian = guardianRequests.has(id) && !guardianRequests.get(id).confirmed;
    profiles.set(id, {
      id, public_id: pid(), role: "player", account_status: "active",
      player_name: meta.tg_terms_version && !pendingGuardian ? meta.tg_player_name : null,
      free_fire_ign: null, free_fire_uid: null, instagram_username: null, kick_username: null,
      date_of_birth: meta.tg_terms_version && !pendingGuardian ? meta.tg_date_of_birth : null,
      onboarding_completed_at: meta.tg_terms_version && !pendingGuardian ? new Date().toISOString() : null,
      created_at: user.created_at,
    });
    if (meta.tg_terms_version) {
      acceptances.set(id, [
        { document_type: "terms", document_version: meta.tg_terms_version, accepted_at: new Date().toISOString() },
        { document_type: "privacy", document_version: meta.tg_privacy_version, accepted_at: new Date().toISOString() },
      ]);
    }
    queueMail(email, "signup", id);
    return sendJson(res, 200, publicUser(user));
  }

  if (p === "/auth/v1/token" && req.method === "POST") {
    const grant = url.searchParams.get("grant_type");
    if (grant === "password") {
      const email = String(body.email ?? "").toLowerCase();
      const user = [...users.values()].find((u) => u.email === email);
      if (!user || user.password !== body.password) return authError(res, 400, "invalid_credentials", "Invalid login credentials");
      if (!user.email_confirmed_at) return authError(res, 400, "email_not_confirmed", "Email not confirmed");
      return sendJson(res, 200, session(user));
    }
    if (grant === "pkce") {
      const user = [...users.values()].find((u) => u.email_confirmed_at) ?? null;
      if (!user) return authError(res, 400, "flow_state_not_found", "invalid flow state");
      return sendJson(res, 200, session(user));
    }
    return authError(res, 400, "unsupported_grant_type", "unsupported");
  }

  if (p === "/auth/v1/verify" && req.method === "POST") {
    const list = [...mailbox.values()].flat();
    const entry = list.find((m) => m.token_hash === body.token_hash && m.type === body.type);
    if (!entry) return authError(res, 403, "otp_expired", "Token has expired or is invalid");
    const user = users.get(entry.user_id);
    if (entry.type === "signup" || entry.type === "email") user.email_confirmed_at = user.email_confirmed_at ?? new Date().toISOString();
    entry.used = true;
    return sendJson(res, 200, session(user));
  }

  if (p === "/auth/v1/user" && req.method === "GET") {
    const u = currentUser(req);
    return u ? sendJson(res, 200, publicUser(u)) : authError(res, 401, "bad_jwt", "invalid JWT");
  }
  if (p === "/auth/v1/user" && req.method === "PUT") {
    const u = currentUser(req);
    if (!u) return authError(res, 401, "bad_jwt", "invalid JWT");
    if (typeof body.password === "string") {
      if (body.password.length < 8) return authError(res, 422, "weak_password", "Password should be at least 8 characters.");
      u.password = body.password;
    }
    return sendJson(res, 200, publicUser(u));
  }

  if (p === "/auth/v1/logout" && req.method === "POST") {
    // Revoke every access token issued to this user, as a real GoTrue sign-out does.
    const u = currentUser(req);
    if (u) for (const [t, uid] of [...tokens]) if (uid === u.id) tokens.delete(t);
    return sendJson(res, 204);
  }

  if (p === "/auth/v1/recover" && req.method === "POST") {
    const email = String(body.email ?? "").toLowerCase();
    const user = [...users.values()].find((u) => u.email === email);
    if (user) queueMail(email, "recovery", user.id);
    return sendJson(res, 200, {});
  }
  if (p === "/auth/v1/resend" && req.method === "POST") {
    const email = String(body.email ?? "").toLowerCase();
    const user = [...users.values()].find((u) => u.email === email);
    if (user && !user.email_confirmed_at) queueMail(email, "signup", user.id);
    return sendJson(res, 200, {});
  }

  // ---- PostgREST ------------------------------------------------------------
  if (p.startsWith("/rest/v1/")) {
    const table = p.slice("/rest/v1/".length);
    const caller = currentUser(req);
    const single = /vnd\.pgrst\.object/.test(req.headers.accept ?? "");

    if (table.startsWith("rpc/")) {
      // Standings are public: anonymous callers get the same answer as signed-in callers.
      if (table === "rpc/get_public_standings") {
        if (failNextRpc === "get_public_standings") {
          failNextRpc = null;
          return sendJson(res, 503, { message: "unavailable", code: "UPSTREAM", details: null, hint: null });
        }
        return sendJson(res, 200, getPublicStandingsMock(body));
      }
      // The guardian link is confirmed by a signed-out guardian (anon), like the real RPC.
      if (table === "rpc/confirm_guardian_consent") {
        const hash = createHash("sha256").update(String(body.p_token ?? ""), "utf8").digest("hex");
        const entry = [...guardianRequests.values()].find((g) => g.token_hash === hash);
        if (!entry || entry.confirmed) return sendJson(res, 400, { code: "P0001", message: "GUARDIAN_LINK_INVALID", details: null, hint: null });
        entry.confirmed = true;
        return sendJson(res, 200, null);
      }
      if (!caller) return sendJson(res, 401, { message: "JWT required" });
      return handleRpc(table.slice(4), body, caller, res);
    }

    if (caller && handleOrganiserTable({ req, res, url, table, method: req.method, body, single, caller, profiles, users, sendJson })) return;
    if (caller && handleAdminTable({ req, res, url, table, method: req.method, body, single, caller, profiles, sendJson })) return;
    if (table === "profiles" && req.method === "GET") {
      const id = matchEq(url.searchParams, "id");
      const rows = [...profiles.values()].filter((r) => caller && r.id === caller.id && (!id || r.id === id));
      return single ? (rows[0] ? sendJson(res, 200, rows[0]) : sendJson(res, 406, { message: "no rows" })) : sendJson(res, 200, rows);
    }
    if (table === "profiles" && req.method === "PATCH") {
      if (!caller) return sendJson(res, 401, { message: "JWT required" });
      const row = profiles.get(caller.id);
      const allowed = ["player_name", "free_fire_ign", "instagram_username", "kick_username"];
      const rejected = Object.keys(body).filter((k) => !allowed.includes(k));
      if (rejected.length) return sendJson(res, 403, { message: `permission denied for table profiles (${rejected.join(",")})` });
      Object.assign(row, body);
      return sendJson(res, 200, [row]);
    }
    if (table === "terms_acceptances" && req.method === "GET") {
      return sendJson(res, 200, caller ? acceptances.get(caller.id) ?? [] : []);
    }
    if (table === "uid_change_requests" && req.method === "GET") {
      const rows = caller ? (uidRequests.get(caller.id) ?? []).slice().reverse() : [];
      return sendJson(res, 200, rows);
    }
    if (table === "legal_document_versions" && req.method === "GET") {
      const want = matchEq(url.searchParams, "is_current");
      const rows = legalRows();
      return sendJson(res, 200, want === null ? rows : rows.filter((r) => String(r.is_current) === want));
    }
    if (table === "tournaments" && req.method === "GET") {
      const id = matchEq(url.searchParams, "id");
      if (id) {
        const row = getTournamentForPublic(id);
        return single ? (row ? sendJson(res, 200, row) : sendJson(res, 406, { message: "no rows" })) : sendJson(res, 200, row ? [row] : []);
      }
      return sendJson(res, 200, listTournamentsForPublic());
    }
    if (["registrations", "team_members"].includes(table) && req.method === "GET") {
      return sendJson(res, 200, []);
    }
    return sendJson(res, 404, { message: `unknown route ${req.method} ${p}` });
  }

  sendJson(res, 404, { message: "not found" });
});

function handleRpc(name, body, caller, res) {
  if (failNextRpc === name) {
    // Simulates a dropped connection or upstream outage. The app must show its generic message.
    failNextRpc = null;
    return sendJson(res, 503, { message: "unavailable", code: "UPSTREAM", details: null, hint: null });
  }
  const row = profiles.get(caller.id);
  const fail = (msg) => sendJson(res, 400, { code: "P0001", message: msg, details: null, hint: null });
  if (handleOrganiserRpc(name, body, caller, { res, sendJson, profiles, users })) return;
  if (handleAdminRpc(name, body, caller, { res, sendJson, profiles })) return;
  if (handleRegistrationRpc(name, body, caller, { res, sendJson, profiles, users })) return;
  if (name === "my_guardian_consent_status") {
    const g = guardianRequests.get(caller.id);
    const status = !g ? "none" : g.confirmed ? "confirmed" : Date.now() - g.created_at > GUARDIAN_EXPIRY_MS ? "expired" : "pending";
    return sendJson(res, 200, status);
  }
  if (name === "my_guardian_request_info") {
    const g = guardianRequests.get(caller.id);
    if (!g) return sendJson(res, 200, { status: "none" });
    const status = g.confirmed ? "confirmed" : Date.now() - g.created_at > GUARDIAN_EXPIRY_MS ? "expired" : "pending";
    const [local, domain] = g.guardian_email.split("@");
    const masked = `${local.slice(0, 1)}***@${domain}`;
    return sendJson(res, 200, {
      status, masked_email: masked, send_count: g.send_count, max_sends: GUARDIAN_MAX_SENDS,
      resend_available_at: g.send_count >= GUARDIAN_MAX_SENDS ? null : new Date(g.last_sent_at + GUARDIAN_RESEND_COOLDOWN_MS).toISOString(),
    });
  }
  if (name === "request_guardian_consent") {
    const age = ageYears(body.p_date_of_birth);
    if (age < 13) return fail("AGE_NOT_ELIGIBLE");
    if (age >= 18) return fail("GUARDIAN_NOT_REQUIRED");
    const email = String(body.p_guardian_email ?? "").toLowerCase();
    if (email === String(users.get(caller.id)?.email ?? "").toLowerCase()) return fail("GUARDIAN_EMAIL_IS_APPLICANT");
    const g = guardianRequests.get(caller.id);
    if (g?.confirmed) return fail("GUARDIAN_ALREADY_CONFIRMED");
    const live = g && Date.now() - g.created_at <= GUARDIAN_EXPIRY_MS;
    if (live) {
      if (g.send_count >= GUARDIAN_MAX_SENDS) return fail("GUARDIAN_SEND_LIMIT");
      if (Date.now() - g.last_sent_at < GUARDIAN_RESEND_COOLDOWN_MS) return fail("GUARDIAN_RESEND_TOO_SOON");
      // A new link replaces the old one, so the earlier link stops working.
      Object.assign(g, { token_hash: body.p_token_hash, guardian_email: email, send_count: g.send_count + 1, last_sent_at: Date.now() });
    } else {
      guardianRequests.set(caller.id, { token_hash: body.p_token_hash, confirmed: false, guardian_email: email, send_count: 1, last_sent_at: Date.now(), created_at: Date.now() });
    }
    return sendJson(res, 200, null);
  }
  if (name === "complete_my_onboarding") {
    if (row.onboarding_completed_at) return fail("ONBOARDING_ALREADY_COMPLETE");
    if (!legalAccepts(body.p_terms_version)) return fail("TERMS_VERSION_NOT_CURRENT");
    if (!legalAccepts(body.p_privacy_version)) return fail("PRIVACY_VERSION_NOT_CURRENT");
    const age = ageYears(body.p_date_of_birth);
    if (age < 13) return fail("AGE_NOT_ELIGIBLE");
    // The checkbox is not evidence. Under 18 needs a guardian who confirmed the emailed link.
    if (age < 18 && !(guardianRequests.get(caller.id)?.confirmed)) return fail("GUARDIAN_CONSENT_NOT_CONFIRMED");
    Object.assign(row, { player_name: body.p_player_name, date_of_birth: body.p_date_of_birth, onboarding_completed_at: new Date().toISOString() });
    acceptances.set(caller.id, [
      { document_type: "terms", document_version: body.p_terms_version, accepted_at: new Date().toISOString() },
      { document_type: "privacy", document_version: body.p_privacy_version, accepted_at: new Date().toISOString() },
    ]);
    return sendJson(res, 200, null);
  }
  if (name === "set_my_free_fire_uid") {
    if (!caller.email_confirmed_at) return fail("EMAIL_NOT_VERIFIED");
    if (row.free_fire_uid) return fail("UID_ALREADY_SET");
    row.free_fire_uid = body.p_uid;
    return sendJson(res, 200, null);
  }
  if (name === "request_free_fire_uid_change") {
    if (!row.free_fire_uid) return fail("UID_NOT_SET");
    if (row.free_fire_uid === body.p_uid) return fail("UID_UNCHANGED");
    const list = uidRequests.get(caller.id) ?? [];
    if (list.some((r) => r.status === "pending")) return fail("PENDING_REQUEST_EXISTS");
    const reqRow = { id: randomUUID(), previous_uid: row.free_fire_uid, requested_uid: body.p_uid, status: "pending", reason: body.p_reason ?? null, created_at: new Date().toISOString(), reviewed_at: null };
    list.push(reqRow);
    uidRequests.set(caller.id, list);
    return sendJson(res, 200, reqRow.id);
  }
  return sendJson(res, 404, { message: `unknown rpc ${name}` });
}

function ageYears(dob) {
  if (!dob) return -1;
  const d = new Date(`${dob}T00:00:00Z`);
  const t = new Date();
  let age = t.getUTCFullYear() - d.getUTCFullYear();
  const m = t.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && t.getUTCDate() < d.getUTCDate())) age -= 1;
  return age;
}

function queueMail(email, type, userId) {
  const list = mailbox.get(email) ?? [];
  list.push({ type, user_id: userId, token_hash: randomBytes(16).toString("hex"), used: false });
  mailbox.set(email, list);
}

server.listen(PORT, "127.0.0.1", () => {
  console.log(`mock supabase listening on ${PORT}`);
});
