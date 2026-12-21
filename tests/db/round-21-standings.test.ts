import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import { freshDatabase, publishTestLegalVersions } from "./harness";
import { asUser, makePlayer, makeSquad, makeTournament, consentSquad, expectFail, type Player, type Q } from "./milestone-4-helpers";

/**
 * Round 21: public standings, real PostgreSQL. Results are inserted as the owner (bypassing RLS) to
 * model organiser-entered data; every read goes through the same RPC the app calls.
 */

let c: pg.Client;
let q: Q;

interface Standing { rank: number; name: string; matches: number; wins: number; kills: number; points: number }

async function standings(tournamentId: string, format: "solo" | "squad", as: "anon" | "authenticated" = "anon", uid: string | null = null): Promise<Standing[]> {
  if (as === "anon") {
    await c.query("set role anon");
    try {
      const { rows } = await c.query("select public.get_public_standings($1, $2) as list", [tournamentId, format]);
      return rows[0].list as Standing[];
    } finally {
      await c.query("reset role");
    }
  }
  const { rows } = await asUser(c, uid, "select public.get_public_standings($1, $2) as list", [tournamentId, format]);
  return rows[0].list as Standing[];
}

async function addMatch(tournamentId: string, status: string, round: number, match: number): Promise<string> {
  const { rows } = await q(
    "insert into public.matches (tournament_id, round_number, match_number, status) values ($1, $2, $3, $4) returning id",
    [tournamentId, round, match, status],
  );
  return rows[0].id as string;
}

async function addResult(matchId: string, registrationId: string, placement: number, kills: number, points: number) {
  await q(
    "insert into public.match_results (match_id, registration_id, placement, kills, points) values ($1, $2, $3, $4, $5)",
    [matchId, registrationId, placement, kills, points],
  );
}

async function soloRegistration(tournamentId: string, p: Player): Promise<string> {
  await asUser(c, p.id, "select public.register_solo($1)", [tournamentId]);
  const { rows } = await q("select id from public.registrations where tournament_id = $1 and player_id = $2", [tournamentId, p.id]);
  return rows[0].id as string;
}

/** Inserts a registration directly (owner). Used only for states the RPCs refuse to create. */
async function directRegistration(tournamentId: string, p: Player, status: string, ign: string): Promise<string> {
  const { rows } = await q(
    `insert into public.registrations (tournament_id, format, player_id, status, public_player_id_snapshot, ign_snapshot, uid_snapshot)
     values ($1, 'solo', $2, $3, $4, $5, '100000000') returning id`,
    [tournamentId, p.id, status, p.publicId, ign],
  );
  return rows[0].id as string;
}

describe("Round 21: public standings", () => {
  before(async () => {
    c = await freshDatabase();
    q = (sql, params) => c.query(sql, params);
    await publishTestLegalVersions(q);
  });
  after(async () => {
    await c?.end();
  });

  test("empty tournament returns an empty array, not sample rows", async () => {
    const t = await makeTournament(q, "solo", { status: "completed" });
    assert.deepEqual(await standings(t, "solo"), []);
  });

  test("one completed result ranks first with the recorded values", async () => {
    const t = await makeTournament(q, "solo");
    const p = await makePlayer(c, "one");
    const reg = await soloRegistration(t, p);
    const m = await addMatch(t, "completed", 1, 1);
    await addResult(m, reg, 1, 7, 25);
    assert.deepEqual(await standings(t, "solo"), [
      { rank: 1, name: "IGN_one", matches: 1, wins: 1, kills: 7, points: 25 },
    ]);
  });

  test("points sum across matches; ranking follows points, then wins, then kills", async () => {
    const t = await makeTournament(q, "solo");
    const a = await makePlayer(c, "a");
    const b = await makePlayer(c, "b");
    const d = await makePlayer(c, "d");
    const ra = await soloRegistration(t, a);
    const rb = await soloRegistration(t, b);
    const rd = await soloRegistration(t, d);
    const m1 = await addMatch(t, "completed", 1, 1);
    const m2 = await addMatch(t, "completed", 1, 2);
    // a: 20 + 10 = 30 points, 1 win, 4 kills. b: 30 points, 1 win, 9 kills. d: 30 points, 0 wins, 12 kills.
    await addResult(m1, ra, 1, 4, 20);
    await addResult(m2, ra, 3, 0, 10);
    await addResult(m1, rb, 2, 9, 20);
    await addResult(m2, rb, 1, 0, 10);
    await addResult(m1, rd, 3, 12, 0);
    await addResult(m2, rd, 2, 0, 30);
    const list = await standings(t, "solo");
    // Points tie at 30 for all three. Wins: b=1, a=1, d=0 -> d last. Then kills: b=9 > a=4.
    assert.deepEqual(list.map((r) => [r.name, r.rank, r.points, r.wins, r.kills, r.matches]), [
      ["IGN_b", 1, 30, 1, 9, 2],
      ["IGN_a", 2, 30, 1, 4, 2],
      ["IGN_d", 3, 30, 0, 12, 2],
    ]);
  });

  test("equal points, wins and kills share a rank (competition ranking)", async () => {
    const t = await makeTournament(q, "solo");
    const x = await makePlayer(c, "x");
    const y = await makePlayer(c, "y");
    const z = await makePlayer(c, "z");
    const rx = await soloRegistration(t, x);
    const ry = await soloRegistration(t, y);
    const rz = await soloRegistration(t, z);
    // x and y each win one match with identical kills and points, so every tiebreaker is equal.
    const m1 = await addMatch(t, "completed", 1, 1);
    const m2 = await addMatch(t, "completed", 1, 2);
    await addResult(m1, rx, 1, 5, 15);
    await addResult(m1, ry, 2, 0, 0);
    await addResult(m1, rz, 3, 1, 5);
    await addResult(m2, ry, 1, 5, 15);
    await addResult(m2, rx, 2, 0, 0);
    await addResult(m2, rz, 3, 1, 0);
    const list = await standings(t, "solo");
    assert.deepEqual(list.map((r) => [r.rank, r.points, r.wins, r.kills]), [[1, 15, 1, 5], [1, 15, 1, 5], [3, 5, 0, 2]]);
  });

  test("solo and squad standings are separate", async () => {
    const t = await makeTournament(q, "squad");
    const leader = await makePlayer(c, "lead");
    const others = [await makePlayer(c, "m1"), await makePlayer(c, "m2"), await makePlayer(c, "m3")];
    const team = await makeSquad(c, leader, others, "Squad Alpha");
    await consentSquad(c, t, team, [leader, ...others]);
    await asUser(c, leader.id, "select public.register_squad($1, $2)", [t, team]);
    const { rows: sq } = await q("select id from public.registrations where tournament_id = $1 and team_id = $2", [t, team]);
    const m = await addMatch(t, "completed", 1, 1);
    await addResult(m, sq[0].id as string, 1, 3, 40);

    const squads = await standings(t, "squad");
    assert.deepEqual(squads, [{ rank: 1, name: "Squad Alpha", matches: 1, wins: 1, kills: 3, points: 40 }]);
    assert.deepEqual(await standings(t, "solo"), []);
  });

  test("results from scheduled, live or cancelled matches never count", async () => {
    const t = await makeTournament(q, "solo");
    const p = await makePlayer(c, "unverified");
    const reg = await soloRegistration(t, p);
    await addResult(await addMatch(t, "scheduled", 1, 1), reg, 1, 9, 99);
    await addResult(await addMatch(t, "live", 1, 2), reg, 1, 9, 99);
    await addResult(await addMatch(t, "cancelled", 1, 3), reg, 1, 9, 99);
    assert.deepEqual(await standings(t, "solo"), []);
  });

  test("draft tournaments are never read", async () => {
    const t = await makeTournament(q, "solo", { status: "draft" });
    const p = await makePlayer(c, "draftplayer");
    const reg = await directRegistration(t, p, "submitted", "IGN_draft");
    await addResult(await addMatch(t, "completed", 1, 1), reg, 1, 2, 50);
    assert.deepEqual(await standings(t, "solo"), []);
  });

  test("rejected and withdrawn entries do not appear", async () => {
    const t = await makeTournament(q, "solo");
    const rej = await directRegistration(t, await makePlayer(c, "rej"), "rejected", "IGN_rejected");
    const wdn = await directRegistration(t, await makePlayer(c, "wdn"), "withdrawn", "IGN_withdrawn");
    const m = await addMatch(t, "completed", 1, 1);
    await addResult(m, rej, 1, 1, 60);
    await addResult(m, wdn, 2, 1, 50);
    assert.deepEqual(await standings(t, "solo"), []);
  });

  test("duplicate result for the same match and registration is refused", async () => {
    const t = await makeTournament(q, "solo");
    const reg = await soloRegistration(t, await makePlayer(c, "dup"));
    const m = await addMatch(t, "completed", 1, 1);
    await addResult(m, reg, 1, 1, 10);
    await assert.rejects(addResult(m, reg, 2, 1, 10), /match_results_registration_key/);
    await assert.rejects(addResult(m, reg, 1, 1, 10), /duplicate key|match_results/);
  });

  test("anonymous and signed-in callers receive the same public data", async () => {
    const t = await makeTournament(q, "solo");
    const p = await makePlayer(c, "pub");
    const reg = await soloRegistration(t, p);
    await addResult(await addMatch(t, "completed", 1, 1), reg, 1, 2, 8);
    const anon = await standings(t, "solo", "anon");
    const authed = await standings(t, "solo", "authenticated", p.id);
    assert.deepEqual(anon, authed);
  });

  test("output exposes no player ids, account ids, UIDs, emails or registration ids", async () => {
    const t = await makeTournament(q, "solo");
    const p = await makePlayer(c, "priv", { uid: "123456789" });
    const reg = await soloRegistration(t, p);
    await addResult(await addMatch(t, "completed", 1, 1), reg, 1, 2, 8);
    const { rows } = await c.query("select email from auth.users where id = $1", [p.id]);
    const text = JSON.stringify(await standings(t, "solo", "anon"));
    for (const secret of [p.id, p.publicId, reg, "123456789", rows[0].email as string]) {
      assert.ok(!text.includes(secret), "standings must not contain private identifiers");
    }
    assert.deepEqual(Object.keys((await standings(t, "solo", "anon"))[0]).sort(), ["kills", "matches", "name", "points", "rank", "wins"]);
  });

  test("invalid format returns an empty array rather than all entries", async () => {
    const t = await makeTournament(q, "solo");
    const reg = await soloRegistration(t, await makePlayer(c, "fmt"));
    await addResult(await addMatch(t, "completed", 1, 1), reg, 1, 2, 8);
    const { rows } = await c.query("select public.get_public_standings($1, 'bogus') as list", [t]);
    assert.deepEqual(rows[0].list, []);
  });

  test("a corrected result changes the ranking immediately", async () => {
    const t = await makeTournament(q, "solo");
    const a = await makePlayer(c, "corr-a");
    const b = await makePlayer(c, "corr-b");
    const ra = await soloRegistration(t, a);
    const rb = await soloRegistration(t, b);
    const m = await addMatch(t, "completed", 1, 1);
    await addResult(m, ra, 1, 1, 10);
    await addResult(m, rb, 2, 1, 5);
    assert.equal((await standings(t, "solo"))[0].name, "IGN_corr-a");
    await q("update public.match_results set points = 2 where match_id = $1 and registration_id = $2", [m, ra]);
    assert.equal((await standings(t, "solo"))[0].name, "IGN_corr-b");
  });

  test("unknown tournament is empty, and anonymous callers still cannot read private registrations", async () => {
    assert.deepEqual(await standings("00000000-0000-0000-0000-000000000000", "solo"), []);
    await c.query("set role anon");
    try {
      await expectFail(c.query("select count(*) from public.registrations"), /permission denied/);
    } finally {
      await c.query("reset role");
    }
  });
});

describe("Round 21: rollback of the standings migration", () => {
  test("rollback I removes get_public_standings and leaves the catalogue as it was before 101500", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { migrationsDir: dir } = await import("./harness");
    const pre = await freshDatabase({ database: "tech_gamer_r21_rbi_pre", stopBefore: "20261221101223" });
    const post = await freshDatabase({ database: "tech_gamer_r21_rbi_post", stopBefore: "20261221113523" });
    try {
      // 101600 sits on top of 101500 and must roll back first. Its rollback is the reverse of its migration.
      await post.query(readFileSync(join(dir, "..", "rollbacks", "R_J_20261221101233_player_lookup_limiter.sql"), "utf8"));
      await post.query(readFileSync(join(dir, "..", "rollbacks", "R_I_20261221101223_public_standings.sql"), "utf8"));
      const fns = async (cl: pg.Client) =>
        (await cl.query(
          `select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as sig, md5(pg_get_functiondef(p.oid)) as def
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname not like 'guard_%' order by 1`,
        )).rows;
      assert.deepEqual(await fns(post), await fns(pre));
    } finally {
      await pre.end().catch(() => {});
      await post.end().catch(() => {});
    }
  });
});
