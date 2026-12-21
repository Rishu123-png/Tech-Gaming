import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import { asRole, createAuthUser, freshDatabase, onboardingMeta, publishTestLegalVersions } from "./harness";

/**
 * Permanent Player IDs (TG-XXXXXX) and the Free Fire UID workflow.
 */

let client: pg.Client;
let alice: string;
let bob: string;
let carol: string;
let dana: string;

/** Commits a statement as an authenticated player (for workflow steps that must persist). */
async function commitAs(uid: string, sql: string, params?: unknown[]) {
  await client.query("begin");
  try {
    await client.query("set local role authenticated");
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid })]);
    const res = await client.query(sql, params);
    await client.query("commit");
    return res;
  } catch (err) {
    await client.query("rollback");
    throw err;
  }
}

async function expectFail(p: Promise<unknown>, pattern: RegExp) {
  await assert.rejects(p, (err: Error) => {
    assert.match(err.message, pattern);
    return true;
  });
}

before(async () => {
  client = await freshDatabase();
  const q = (sql: string, params?: unknown[]) => client.query(sql, params);
  await publishTestLegalVersions(q);
  alice = await createAuthUser(q, { email: "a@test.invalid", meta: onboardingMeta("Alice", "1998-05-01") });
  bob = await createAuthUser(q, { email: "b@test.invalid", meta: onboardingMeta("Bob", "1999-02-10") });
  carol = await createAuthUser(q, { email: "c@test.invalid", meta: onboardingMeta("Carol", "1995-04-04") });
  dana = await createAuthUser(q, { email: "d@test.invalid", meta: onboardingMeta("Dana", "1996-06-06") });
  await q("update public.profiles set free_fire_uid = '123456789' where id = $1", [alice]);
});

after(async () => {
  await client?.end();
});

describe("permanent Player IDs", () => {
  it("every account receives a TG-XXXXXX Player ID that is separate from its UUID", async () => {
    const { rows } = await client.query<{ id: string; public_id: string }>("select id, public_id from public.profiles");
    assert.ok(rows.length >= 4);
    for (const r of rows) {
      assert.match(r.public_id, /^TG-\d{6}$/);
      assert.notEqual(r.public_id.replace("TG-", ""), r.id.replace(/-/g, "").slice(0, 6));
      assert.ok(!r.public_id.includes(r.id.slice(0, 8)));
    }
  });

  it("Player IDs are unique across a 1,000-account batch", async () => {
    await client.query("begin");
    try {
      await client.query(
        `insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
         select 'bulk' || g || '@test.invalid', now(), '{"provider":"google"}'::jsonb
         from generate_series(1, 1000) g`,
      );
      const res = await client.query(
        `select count(*)::int as total, count(distinct public_id)::int as distinct_ids,
                count(*) filter (where public_id !~ '^TG-[0-9]{6}$')::int as malformed
           from public.profiles`,
      );
      const row = res.rows[0];
      assert.equal(row.malformed, 0, "every ID must match TG-XXXXXX");
      assert.equal(row.distinct_ids, row.total, "no two accounts may share a Player ID");
      await client.query("commit");
    } catch (err) {
      await client.query("rollback");
      throw err;
    }
  });

  it("the database rejects a duplicate Player ID even if application code tried to write one", async () => {
    const existing = await client.query<{ public_id: string }>("select public_id from public.profiles where id = $1", [alice]);
    await client.query("begin");
    try {
      await expectFail(
        client.query(
          "insert into public.profiles (id, public_id) values (gen_random_uuid(), $1)",
          [existing.rows[0].public_id],
        ),
        /profiles_public_id_key/,
      );
    } finally {
      await client.query("rollback");
    }
  });

  it("a collision during account creation is retried and the account still gets a unique ID", async () => {
    const taken = await client.query<{ public_id: string }>("select public_id from public.profiles where id = $1", [alice]);
    const fresh = "TG-987654";
    assert.notEqual(taken.rows[0].public_id, fresh);
    const occupied = await client.query("select 1 from public.profiles where public_id = $1", [fresh]);
    assert.equal(occupied.rows.length, 0, "test precondition: the fallback ID must be free");

    await client.query("begin");
    try {
      // Test-only override (rolled back): first candidate collides, second is free.
      await client.query("create sequence public.tg_test_candidate_seq");
      await client.query(
        `create or replace function public.generate_public_player_id()
         returns text language plpgsql set search_path = '' as $$
         begin
           if nextval('public.tg_test_candidate_seq') = 1 then
             return (select public_id from public.profiles where id = '${alice}');
           end if;
           return 'TG-987654';
         end $$`,
      );
      const created = await createAuthUser(client.query.bind(client), { email: "retry@test.invalid", meta: { provider: "google" } });
      const row = await client.query("select public_id from public.profiles where id = $1", [created]);
      assert.equal(row.rows[0].public_id, fresh);
    } finally {
      await client.query("rollback");
    }
  });

  it("retries are bounded: persistent collisions fail with the unique constraint instead of looping forever", async () => {
    const taken = await client.query<{ public_id: string }>("select public_id from public.profiles where id = $1", [alice]);
    await client.query("begin");
    try {
      await client.query(
        `create or replace function public.generate_public_player_id()
         returns text language plpgsql set search_path = '' as $$
         begin return '${taken.rows[0].public_id}'; end $$`,
      );
      await expectFail(
        createAuthUser(client.query.bind(client), { email: "stuck@test.invalid", meta: { provider: "google" } }),
        /profiles_public_id_key/,
      );
    } finally {
      await client.query("rollback");
    }
  });

  it("a Player ID cannot be changed by the player", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: alice }, (q) => q("update public.profiles set public_id = 'TG-000001' where id = auth.uid()")),
      /permission denied for table profiles/,
    );
  });
});

describe("Free Fire UID workflow", () => {
  it("rejects malformed UIDs on both the function and the table constraint", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: carol }, (q) => q("select public.set_my_free_fire_uid('12ab')")),
      /INVALID_UID/,
    );
    await expectFail(
      asRole(client, { role: "authenticated", uid: carol }, (q) => q("select public.set_my_free_fire_uid('1234567')")),
      /INVALID_UID/,
    );
    await expectFail(
      client.query("update public.profiles set free_fire_uid = 'bad' where id = $1", [carol]),
      /profiles_uid_format/,
    );
  });

  it("the first UID is set once by the player", async () => {
    await commitAs(carol, "select public.set_my_free_fire_uid('444555666')");
    const row = await client.query("select free_fire_uid from public.profiles where id = $1", [carol]);
    assert.equal(row.rows[0].free_fire_uid, "444555666");
    await expectFail(commitAs(carol, "select public.set_my_free_fire_uid('999888777')"), /UID_ALREADY_SET/);
  });

  it("a later UID change cannot be made directly on the profile", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: alice }, (q) => q("update public.profiles set free_fire_uid = '111222333' where id = auth.uid()")),
      /permission denied for table profiles/,
    );
  });

  it("a UID change requires a UID to already exist, and must differ from the current one", async () => {
    await expectFail(commitAs(dana, "select public.request_free_fire_uid_change('555111222', null)"), /UID_NOT_SET/);
    await expectFail(commitAs(alice, "select public.request_free_fire_uid_change('123456789', null)"), /UID_UNCHANGED/);
  });

  it("a change request is created as pending and leaves the current UID untouched", async () => {
    const res = await commitAs(alice, "select public.request_free_fire_uid_change('222333444', 'New account after reinstall') as id");
    assert.ok(res.rows[0].id);
    const req = await asRole(client, { role: "authenticated", uid: alice }, async (q) =>
      (await q("select status, previous_uid, requested_uid, reviewed_at from public.uid_change_requests")).rows,
    );
    assert.equal(req.length, 1);
    assert.equal(req[0].status, "pending");
    assert.equal(req[0].previous_uid, "123456789");
    assert.equal(req[0].requested_uid, "222333444");
    assert.equal(req[0].reviewed_at, null);
    const profile = await client.query("select free_fire_uid from public.profiles where id = $1", [alice]);
    assert.equal(profile.rows[0].free_fire_uid, "123456789", "the UID must not change before admin approval");
  });

  it("a player cannot open a second pending request", async () => {
    await expectFail(
      commitAs(alice, "select public.request_free_fire_uid_change('333444555', null)"),
      /PENDING_REQUEST_EXISTS/,
    );
  });

  it("a player cannot write, approve or delete their own request directly", async () => {
    await expectFail(
      asRole(client, { role: "authenticated", uid: alice }, (q) =>
        q("update public.uid_change_requests set status = 'approved', reviewed_at = now() where user_id = auth.uid()"),
      ),
      /permission denied for table uid_change_requests/,
    );
    await expectFail(
      asRole(client, { role: "authenticated", uid: alice }, (q) =>
        q("insert into public.uid_change_requests (user_id, requested_uid, status) values (auth.uid(), '777888999', 'approved')"),
      ),
      /permission denied for table uid_change_requests/,
    );
    await expectFail(
      asRole(client, { role: "authenticated", uid: alice }, (q) => q("delete from public.uid_change_requests where user_id = auth.uid()")),
      /permission denied for table uid_change_requests/,
    );
  });

  it("a player cannot read another player's requests", async () => {
    const rows = await asRole(client, { role: "authenticated", uid: bob }, async (q) =>
      (await q("select id from public.uid_change_requests")).rows,
    );
    assert.equal(rows.length, 0);
  });

  it("the trigger rejects review fields set by a non-admin, even via a privileged path", async () => {
    const req = await client.query("select id from public.uid_change_requests where user_id = $1", [alice]);
    await expectFail(
      client.query(
        "update public.uid_change_requests set status = 'approved', reviewed_by = $2, reviewed_at = now() where id = $1",
        [req.rows[0].id, bob],
      ),
      /REVIEWER_NOT_ADMIN/,
    );
  });

  it("a reviewed request is final: it cannot be re-opened or re-reviewed", async () => {
    // Admin review is Milestone 5; here we exercise the state machine with an admin reviewer.
    await client.query("select public.designate_master_admin($1)", [bob]); // owner-only designation (Phase 3)
    const req = await client.query("select id from public.uid_change_requests where user_id = $1", [alice]);
    await client.query(
      "update public.uid_change_requests set status = 'rejected', reviewed_by = $2, reviewed_at = now() where id = $1",
      [req.rows[0].id, bob],
    );
    await expectFail(
      client.query("update public.uid_change_requests set status = 'approved', reviewed_at = now() where id = $1", [req.rows[0].id]),
      /REQUEST_ALREADY_REVIEWED/,
    );
    // A rejected request frees the slot, so the player may ask again.
    const again = await commitAs(alice, "select public.request_free_fire_uid_change('222333444', 'Retry') as id");
    assert.ok(again.rows[0].id);
  });

  it("the public view never exposes UID requests or UIDs", async () => {
    const cols = await client.query(
      `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = 'public_player_profiles'`,
    );
    const names = cols.rows.map((r) => r.column_name).sort();
    assert.deepEqual(names, ["free_fire_ign", "player_name", "public_id"]);
  });
});
