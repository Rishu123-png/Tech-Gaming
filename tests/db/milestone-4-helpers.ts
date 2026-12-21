import assert from "node:assert/strict";
import type pg from "pg";
import { createAuthUser, onboardingMeta } from "./harness";

/**
 * Shared Milestone 4 test helpers (local PostgreSQL only).
 * Client calls run as the real `authenticated` role with JWT claims, so RLS and grants are exercised.
 */

export type Q = (sql: string, params?: unknown[]) => Promise<pg.QueryResult>;

/** Runs one statement as an authenticated user, in autocommit, and always resets the role. */
export async function asUser(c: pg.Client, uid: string | null, sql: string, params?: unknown[]): Promise<pg.QueryResult> {
  await c.query("set role authenticated");
  try {
    await c.query("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub: uid, role: "authenticated" }),
    ]);
    return await c.query(sql, params);
  } finally {
    await c.query("reset role");
    await c.query("select set_config('request.jwt.claims', '', false)");
  }
}

export async function expectFail(p: Promise<unknown>, pattern: RegExp) {
  await assert.rejects(p, (err: Error) => {
    assert.match(err.message, pattern);
    return true;
  });
}

export interface Player {
  id: string;
  publicId: string;
}

/** Creates an account. `complete` = onboarding done; `verified` = email confirmed. */
export async function makePlayer(
  c: pg.Client,
  label: string,
  opts: { complete?: boolean; verified?: boolean; ign?: string | null; uid?: string | null; social?: "ig" | "kick" | null } = {},
): Promise<Player> {
  const q: Q = (sql, params) => c.query(sql, params);
  const complete = opts.complete ?? true;
  const id = await createAuthUser(q, {
    email: `m4-${label}-${Math.random().toString(36).slice(2, 8)}@test.invalid`,
    verified: opts.verified ?? true,
    meta: complete ? onboardingMeta(`Player ${label}`, "1999-04-12") : {},
  });
  const ign = opts.ign === undefined ? `IGN_${label}` : opts.ign;
  const uid = opts.uid === undefined ? `1000${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}` : opts.uid;
  const social = opts.social === undefined ? "ig" : opts.social;
  await q(
    `update public.profiles
        set free_fire_ign = $2, free_fire_uid = $3,
            instagram_username = $4, kick_username = $5
      where id = $1`,
    [id, ign, uid, social === "ig" ? `ig${label.replace(/[^A-Za-z0-9]/g, "")}` : null, social === "kick" ? `kick${label.replace(/[^A-Za-z0-9]/g, "")}` : null],
  );
  const { rows } = await q("select public_id from public.profiles where id = $1", [id]);
  return { id, publicId: rows[0].public_id as string };
}

/**
 * TEST-ONLY organiser fixture. Mirrors what admin_create_organiser does (role change plus organiser row) using the
 * superuser session, so suites that are not about organiser approval can own tournaments. Never used by the app.
 */
export async function makeOrganiserFixture(q: Q, label = "org"): Promise<string> {
  const uid = await createAuthUser(q, {
    email: `org-${label}-${Math.random().toString(36).slice(2, 8)}@test.invalid`,
    verified: true,
    meta: onboardingMeta(`Organiser ${label}`, "1990-01-01"),
  });
  await q("select set_config('app.role_change_authorised', 'yes', false)");
  await q("update public.profiles set role = 'organiser' where id = $1", [uid]);
  await q("select set_config('app.role_change_authorised', '', false)");
  const { rows } = await q("insert into public.organisers (profile_id, display_name) values ($1, $2) returning id", [uid, `Org ${label}`]);
  return rows[0].id as string;
}

export async function makeTournament(
  q: Q,
  format: "solo" | "squad",
  opts: { status?: string; deadlineOffset?: string; organiserId?: string } = {},
): Promise<string> {
  const organiserId = opts.organiserId ?? (await makeOrganiserFixture(q, format));
  const { rows } = await q(
    `insert into public.tournaments (slug, title, format, status, registration_deadline, organiser_id)
     values ($1, $2, $3, $4, now() + $5::interval, $6)
     returning id`,
    [`m4-${format}-${Math.random().toString(36).slice(2, 10)}`, `M4 ${format} test`, format, opts.status ?? "upcoming", opts.deadlineOffset ?? "30 days", organiserId],
  );
  return rows[0].id as string;
}

/** Every roster member grants consent for this squad's entry (M2). Each call runs as that member. */
export async function consentSquad(c: pg.Client, tournamentId: string, teamId: string, members: Player[]) {
  for (const m of members) {
    await asUser(c, m.id, "select public.grant_squad_registration_consent($1, $2)", [tournamentId, teamId]);
  }
}

export async function makeSquad(c: pg.Client, leader: Player, others: Player[], name: string): Promise<string> {
  const { rows } = await asUser(c, leader.id, "select public.create_squad($1) as id", [name]);
  const teamId = rows[0].id as string;
  for (const m of others) {
    const { rows: inv } = await inviteOk(c, leader.id, teamId, m.publicId);
    await asUser(c, m.id, "select public.respond_to_squad_invitation($1, true)", [inv[0].id]);
  }
  return teamId;
}


/**
 * invite_to_squad (Round 21) returns a status object instead of raising, so each attempt is logged even when refused.
 * The raw call, for tests that check the status directly.
 */
export async function inviteRaw(c: pg.Client, uid: string, teamId: string, publicId: string): Promise<{ status: string; invitation_id?: string }> {
  const { rows } = await asUser(c, uid, "select public.invite_to_squad($1, $2) as result", [teamId, publicId]);
  return rows[0].result as { status: string; invitation_id?: string };
}

/** Successful invitation. Returns the same row shape as the old call, so callers can read rows[0].id. */
export async function inviteOk(c: pg.Client, uid: string, teamId: string, publicId: string): Promise<{ rows: { id: string }[] }> {
  const r = await inviteRaw(c, uid, teamId, publicId);
  assert.equal(r.status, "OK", `expected OK, got ${r.status}`);
  return { rows: [{ id: r.invitation_id as string }] };
}

/**
 * Refused invitation. Asserts the exact status code and that this refusal was written to the attempt log,
 * so a refusal is counted against the limiter.
 */
export async function inviteRefused(c: pg.Client, uid: string, teamId: string, publicId: string, code: string): Promise<void> {
  const before = await refusedAttempts(c, uid);
  const r = await inviteRaw(c, uid, teamId, publicId);
  assert.equal(r.status, code, `expected ${code}, got ${r.status}`);
  assert.equal(await refusedAttempts(c, uid), before + 1, "a refused lookup must be logged");
}

/** Number of refused lookups logged for an account. Reads as the table owner, since clients cannot read the log. */
export async function refusedAttempts(c: pg.Client, uid: string): Promise<number> {
  const { rows } = await c.query("select count(*)::int as n from public.player_lookup_attempts where actor_id = $1 and outcome = 'refused'", [uid]);
  return rows[0].n as number;
}
