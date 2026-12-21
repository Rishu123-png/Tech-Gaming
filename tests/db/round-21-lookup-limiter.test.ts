import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { freshDatabase, migrationsDir, publishTestLegalVersions } from "./harness";
import { openSession } from "./concurrency-helpers";
import {
  asUser,
  expectFail,
  inviteOk,
  inviteRaw,
  makePlayer,
  makeSquad,
  refusedAttempts,
  type Player,
  type Q,
} from "./milestone-4-helpers";

/**
 * Round 21: durable Player ID lookup limiter, real PostgreSQL.
 * Every lookup goes through invite_to_squad. The limiter counts successful and refused attempts per account.
 * These tests seed the attempt log as the table owner (a fixture, test-only), then read the outcome through the
 * same RPC the app calls.
 */

let c: pg.Client;
let q: Q;
const clients: pg.Client[] = [];
const DB = "tech_gamer_r21_limiter";
const rollbackDir = join(migrationsDir, "..", "rollbacks");
const rollback = (name: string) => readFileSync(join(rollbackDir, name), "utf8");

async function seedAttempts(uid: string, n: number, outcome: "invited" | "refused", ageSql = "now()") {
  await q(
    `insert into public.player_lookup_attempts (actor_id, outcome, created_at)
     select $1, $2, ${ageSql} from generate_series(1, $3)`,
    [uid, outcome, n],
  );
}

async function attemptCount(uid: string): Promise<number> {
  const { rows } = await q("select count(*)::int as n from public.player_lookup_attempts where actor_id = $1", [uid]);
  return rows[0].n as number;
}

async function setupSquad(label: string): Promise<{ leader: Player; teamId: string }> {
  const leader = await makePlayer(c, `${label}L`);
  const teamId = await makeSquad(c, leader, [], `Squad ${label}`);
  return { leader, teamId };
}

describe("Round 21: Player ID lookup limiter", () => {
  before(async () => {
    c = await freshDatabase({ database: DB });
    q = (sql, params) => c.query(sql, params);
    await publishTestLegalVersions(q);
  });
  after(async () => {
    for (const x of clients) await x.end().catch(() => {});
    await c?.end();
  });

  test("unknown and ineligible Player IDs get the same refusal, and both are logged", async () => {
    const { leader, teamId } = await setupSquad("unk");
    const ineligible = await makePlayer(c, "unkInelig", { ign: null });
    let ghost = "TG-999991";
    while ((await q("select 1 from public.profiles where public_id = $1", [ghost])).rowCount) ghost = "TG-999992";

    const before = await refusedAttempts(c, leader.id);
    const a = await inviteRaw(c, leader.id, teamId, ghost);
    const b = await inviteRaw(c, leader.id, teamId, ineligible.publicId);
    assert.equal(a.status, "PLAYER_UNAVAILABLE");
    assert.equal(b.status, "PLAYER_UNAVAILABLE");
    assert.equal(a.invitation_id, undefined, "a refusal returns no invitation id");
    assert.equal(await refusedAttempts(c, leader.id), before + 2, "both unknown and ineligible refusals are logged");
  });

  test("a successful invitation is logged as invited and does not count as refused", async () => {
    const { leader, teamId } = await setupSquad("ok");
    const target = await makePlayer(c, "okT");
    const refusedBefore = await refusedAttempts(c, leader.id);
    await inviteOk(c, leader.id, teamId, target.publicId);
    const { rows } = await q("select outcome from public.player_lookup_attempts where actor_id = $1", [leader.id]);
    assert.deepEqual(rows.map((r) => r.outcome), ["invited"]);
    assert.equal(await refusedAttempts(c, leader.id), refusedBefore);
  });

  test("the limit is checked before any lookup: at 60 in the hour the call is refused and not logged", async () => {
    const { leader, teamId } = await setupSquad("hour");
    await seedAttempts(leader.id, 60, "refused");
    const target = await makePlayer(c, "hourT");
    const before = await attemptCount(leader.id);
    const r = await inviteRaw(c, leader.id, teamId, target.publicId);
    assert.equal(r.status, "PLAYER_LOOKUP_RATE_LIMITED");
    assert.equal(await attemptCount(leader.id), before, "a blocked call is not logged, so it cannot extend its own block");
  });

  test("the 24-hour limit blocks at 200 even when none fall in the last hour", async () => {
    const { leader, teamId } = await setupSquad("day");
    await seedAttempts(leader.id, 200, "refused", "now() - interval '2 hours'");
    const target = await makePlayer(c, "dayT");
    assert.equal((await inviteRaw(c, leader.id, teamId, target.publicId)).status, "PLAYER_LOOKUP_RATE_LIMITED");
  });

  test("expiry: attempts older than the window stop counting", async () => {
    const hourOld = await setupSquad("exp1");
    await seedAttempts(hourOld.leader.id, 60, "refused", "now() - interval '61 minutes'");
    const t1 = await makePlayer(c, "exp1T");
    // The target is eligible, so the call proceeds: the old attempts do not block it.
    assert.equal((await inviteRaw(c, hourOld.leader.id, hourOld.teamId, t1.publicId)).status, "OK");

    const dayOld = await setupSquad("exp2");
    await seedAttempts(dayOld.leader.id, 200, "refused", "now() - interval '25 hours'");
    const t2 = await makePlayer(c, "exp2T");
    assert.equal((await inviteRaw(c, dayOld.leader.id, dayOld.teamId, t2.publicId)).status, "OK");
  });

  test("concurrent lookups from one account are serialised: exactly the allowed number get through", async () => {
    const { leader, teamId } = await setupSquad("conc");
    await seedAttempts(leader.id, 59, "refused");
    const targets = await Promise.all([1, 2, 3, 4, 5].map((i) => makePlayer(c, `concT${i}`)));
    const sessions = await Promise.all(targets.map(() => openSession(DB)));
    clients.push(...sessions);
    for (const s of sessions) await s.query("set statement_timeout = '15s'");

    const results = await Promise.all(
      sessions.map((s, i) => asUser(s, leader.id, "select public.invite_to_squad($1, $2) as result", [teamId, targets[i].publicId])),
    );
    const statuses = results.map((r) => (r.rows[0].result as { status: string }).status).sort();
    // 59 logged + 1 allowed = 60. The other four see the lock queue and the full count, and are refused.
    // The targets are eligible, so the one call that gets through succeeds.
    assert.deepEqual(statuses, ["OK", "PLAYER_LOOKUP_RATE_LIMITED", "PLAYER_LOOKUP_RATE_LIMITED", "PLAYER_LOOKUP_RATE_LIMITED", "PLAYER_LOOKUP_RATE_LIMITED"]);
    assert.equal(await attemptCount(leader.id), 60, "exactly one more attempt was logged");
  });

  test("multiple accounts: one account at its limit does not block another", async () => {
    const blocked = await setupSquad("multiA");
    await seedAttempts(blocked.leader.id, 60, "refused");
    const other = await setupSquad("multiB");
    const target = await makePlayer(c, "multiT");
    assert.equal((await inviteRaw(c, blocked.leader.id, blocked.teamId, target.publicId)).status, "PLAYER_LOOKUP_RATE_LIMITED");
    assert.equal((await inviteRaw(c, other.leader.id, other.teamId, target.publicId)).status, "OK");
  });

  test("the invitation quotas still apply: a leader's 11th successful invitation in an hour is refused as INVITE_RATE_LIMITED", async () => {
    const { leader } = await setupSquad("quota");
    const ts = await Promise.all(Array.from({ length: 11 }, (_, i) => makePlayer(c, `quotaT${i}`)));
    // The squad pending cap (3) would stop one squad first, so each invitation uses a fresh squad led by this account.
    let made = 0;
    for (let i = 0; i < 11; i++) {
      const squad = await asUser(c, leader.id, "select public.create_squad($1) as id", [`Quota ${i}`]);
      const r = await inviteRaw(c, leader.id, squad.rows[0].id as string, ts[i].publicId);
      if (r.status === "OK") made++;
      else {
        assert.equal(r.status, "INVITE_RATE_LIMITED");
        assert.equal(i, 10, "the eleventh successful invitation is the one refused");
      }
    }
    assert.equal(made, 10);
  });

  test("bypass: clients cannot write, read, or reset the attempt log", async () => {
    const { leader } = await setupSquad("bypass");
    await expectFail(asUser(c, leader.id, "insert into public.player_lookup_attempts (actor_id, outcome) values ($1, 'refused')", [leader.id]), /permission denied/);
    await expectFail(asUser(c, leader.id, "select count(*) from public.player_lookup_attempts"), /permission denied/);
    await expectFail(asUser(c, leader.id, "delete from public.player_lookup_attempts"), /permission denied/);
    await expectFail(asUser(c, leader.id, "select public.prune_player_lookup_attempts()"), /permission denied/);
    await expectFail(asUser(c, leader.id, "select public.invite_to_squad_core(gen_random_uuid(), 'TG-000000')"), /permission denied/);
  });

  test("bypass: anonymous callers cannot reach the lookup at all", async () => {
    await c.query("set role anon");
    try {
      await expectFail(c.query("select public.invite_to_squad(gen_random_uuid(), 'TG-000000')"), /permission denied/);
    } finally {
      await c.query("reset role");
    }
  });

  test("every lookup endpoint: only invite_to_squad takes a Player ID, and no client role reads the directory", async () => {
    // Client-callable only: a function a signed-in or anonymous caller can execute.
    const { rows } = await q(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and pg_get_function_identity_arguments(p.oid) ilike '%public_id%'
          and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
        order by 1`,
    );
    assert.deepEqual(rows.map((r) => r.proname), ["invite_to_squad"]);
    await expectFail(asUser(c, (await makePlayer(c, "dirP")).id, "select public_id from public.player_directory"), /permission denied/);
  });

  test("retention: prune removes attempts older than seven days, keeps recent ones, and clients cannot run it", async () => {
    const { leader } = await setupSquad("pr");
    await seedAttempts(leader.id, 3, "invited", "now() - interval '10 days'");
    await seedAttempts(leader.id, 2, "refused", "now() - interval '1 day'");
    const { rows } = await q("select public.prune_player_lookup_attempts() as n");
    assert.ok(rows[0].n >= 3, `prune removed ${rows[0].n} rows, expected at least the 3 old ones`);
    assert.equal(await attemptCount(leader.id), 2, "recent attempts must survive pruning");
    const { rows: priv } = await q(
      `select has_function_privilege('authenticated', 'public.prune_player_lookup_attempts(interval)'::regprocedure, 'execute') as auth,
              has_function_privilege('anon', 'public.prune_player_lookup_attempts(interval)'::regprocedure, 'execute') as anon,
              has_function_privilege('service_role', 'public.prune_player_lookup_attempts(interval)'::regprocedure, 'execute') as svc`,
    );
    assert.deepEqual(priv[0], { auth: false, anon: false, svc: true });
  });

  test("the signature takes no client counter: only the squad and the Player ID", async () => {
    const { rows } = await q("select pg_get_function_identity_arguments('public.invite_to_squad(uuid,text)'::regprocedure) as a");
    assert.equal(rows[0].a, "p_team_id uuid, p_player_public_id text");
  });
});

describe("Round 21: rollback of the lookup limiter", () => {
  // This block runs after the describe above has closed its own clients, so it closes its own.
  after(async () => {
    for (const x of clients.splice(0)) await x.end().catch(() => {});
  });

  test("rollback J restores the Milestone 4 invite_to_squad definition exactly and drops the attempt log", async () => {
    const pre = await freshDatabase({ database: "tech_gamer_r21_rbj_pre", stopBefore: "20261221101233" });
    const post = await freshDatabase({ database: "tech_gamer_r21_rbj_post", stopBefore: "20261221113523" });
    clients.push(pre, post);
    // Attempts recorded before rollback are discarded. They are a rate window, not business data.
    await publishTestLegalVersions((sql, params) => post.query(sql, params));
    const leader = await makePlayer(post, "rbjL");
    const squad = await makeSquad(post, leader, [], "Rollback squad");
    await inviteRaw(post, leader.id, squad, "TG-000000");
    await post.query(rollback("R_J_20261221101233_player_lookup_limiter.sql"));

    const def = async (cl: pg.Client) =>
      (await cl.query("select md5(pg_get_functiondef('public.invite_to_squad(uuid,text)'::regprocedure)) as d")).rows[0].d;
    assert.equal(await def(post), await def(pre));
    const tables = async (cl: pg.Client) =>
      (await cl.query("select tablename from pg_tables where schemaname = 'public' and tablename = 'player_lookup_attempts'")).rowCount;
    assert.equal(await tables(post), 0);
    assert.equal(await tables(pre), 0);
    // After rollback the function returns a uuid again, as in Milestone 4.
    await expectFail(asUser(post, leader.id, "select public.invite_to_squad($1, $2) as id", [squad, "TG-000000"]), /PLAYER_UNAVAILABLE/);
  });
});

