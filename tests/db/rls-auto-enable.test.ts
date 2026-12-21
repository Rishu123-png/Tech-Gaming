import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { asRole, freshDatabase, inRollback } from "./harness";

/**
 * Evidence for the rls_auto_enable() finding.
 * The function is NOT defined in this repository. This test simulates a hosted copy:
 * a SECURITY DEFINER function plus an event trigger that enables RLS on new public tables,
 * with client-role EXECUTE granted (the risky state the advisor reports).
 * It then applies the hardening migration and checks:
 *   1. anon/authenticated can no longer EXECUTE the function;
 *   2. the event trigger still runs and still enables RLS on new tables (not disabled).
 */

let client: pg.Client;
const migration = readFileSync(join(process.cwd(), "supabase/migrations/20261221100906_harden_rls_auto_enable.sql"), "utf8");

before(async () => {
  client = await freshDatabase();
  // Simulated hosted state, created as the owner. Client EXECUTE is granted, as the advisor reports.
  await client.query(`
    create or replace function public.rls_auto_enable()
    returns event_trigger
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare r record;
    begin
      for r in select * from pg_event_trigger_ddl_commands()
               where command_tag = 'CREATE TABLE' and schema_name = 'public' loop
        execute format('alter table %s enable row level security', r.object_identity);
      end loop;
    end $$;
  `);
  await client.query("grant execute on function public.rls_auto_enable() to public, anon, authenticated");
  await client.query("create event trigger ensure_rls_on_new_tables on ddl_command_end when tag in ('CREATE TABLE') execute function public.rls_auto_enable()");
});

after(async () => {
  await client?.end();
});

describe("rls_auto_enable() hardening", () => {
  it("the simulated hosted state is exposed before the migration (anon can EXECUTE)", async () => {
    const res = await client.query(
      "select has_function_privilege('anon', 'public.rls_auto_enable()', 'execute') as anon_can_execute",
    );
    assert.equal(res.rows[0].anon_can_execute, true, "precondition: the finding must be reproducible");
  });

  it("the hardening migration removes client-role EXECUTE", async () => {
    await client.query(migration);
    const res = await client.query(`
      select has_function_privilege('anon', 'public.rls_auto_enable()', 'execute') as anon,
             has_function_privilege('authenticated', 'public.rls_auto_enable()', 'execute') as authenticated`);
    assert.equal(res.rows[0].anon, false);
    assert.equal(res.rows[0].authenticated, false);
  });

  it("a client cannot call the function through the API role", async () => {
    await assert.rejects(
      asRole(client, { role: "anon" }, (q) => q("select public.rls_auto_enable()")),
      /permission denied for function rls_auto_enable/,
    );
  });

  it("the event trigger is untouched and still enables RLS on new public tables", async () => {
    await inRollback(client, async (q) => {
      const trg = await q("select evtenabled from pg_event_trigger where evtname = 'ensure_rls_on_new_tables'");
      assert.equal(trg.rows[0].evtenabled, "O", "event trigger must stay enabled");
      await q("create table public.rls_probe_table (id int)");
      const rls = await q("select relrowsecurity from pg_class where oid = 'public.rls_probe_table'::regclass");
      assert.equal(rls.rows[0].relrowsecurity, true, "trigger must still enable RLS on the new table");
    });
  });

  it("the migration is a no-op when the function does not exist", async () => {
    await inRollback(client, async (q) => {
      await q("drop function public.rls_auto_enable() cascade");
      await q(migration); // must not raise
    });
  });
});
