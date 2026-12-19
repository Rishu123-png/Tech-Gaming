import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import { freshDatabase, migrationFiles } from "./harness";

const EXPECTED_TABLES = [
  "legal_document_versions",
  "profiles",
  "terms_acceptances",
  "uid_change_requests",
  "tournaments",
  "teams",
  "team_members",
  "registrations",
  "matches",
  "match_results",
];

let client: pg.Client;

before(async () => {
  client = await freshDatabase();
});

after(async () => {
  await client?.end();
});

describe("migrations", () => {
  it("applies every migration file in order to a fresh database", () => {
    assert.ok(migrationFiles().length >= 4, "expected the core, function, RLS and seed migrations");
  });

  it("creates every required table in public", async () => {
    const { rows } = await client.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public'",
    );
    const names = new Set(rows.map((r) => r.tablename));
    for (const t of EXPECTED_TABLES) assert.ok(names.has(t), `missing table ${t}`);
  });

  it("enables Row Level Security on every table in public", async () => {
    const { rows } = await client.query<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'`,
    );
    assert.ok(rows.length >= EXPECTED_TABLES.length);
    for (const r of rows) assert.equal(r.relrowsecurity, true, `RLS disabled on ${r.relname}`);
  });

  it("uses UUID primary keys on every table", async () => {
    const { rows } = await client.query<{ table_name: string; data_type: string }>(
      `select c.table_name, c.data_type
         from information_schema.columns c
         join information_schema.table_constraints tc
           on tc.table_schema = c.table_schema and tc.table_name = c.table_name and tc.constraint_type = 'PRIMARY KEY'
         join information_schema.key_column_usage k
           on k.constraint_name = tc.constraint_name and k.column_name = c.column_name
        where c.table_schema = 'public' and c.column_name = 'id'`,
    );
    for (const t of EXPECTED_TABLES) {
      const row = rows.find((r) => r.table_name === t);
      assert.ok(row, `no id column on ${t}`);
      assert.equal(row.data_type, "uuid", `${t}.id is not a UUID`);
    }
  });

  it("declares the required unique and foreign-key constraints", async () => {
    const { rows } = await client.query<{ conname: string; contype: string }>(
      `select conname, contype from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname = 'public'`,
    );
    const names = new Set(rows.map((r) => r.conname));
    for (const required of [
      "profiles_public_id_key",
      "profiles_public_id_format",
      "legal_document_versions_type_version_key",
      "terms_acceptances_user_doc_key",
      "terms_acceptances_version_fk",
      "team_members_team_user_key",
      "registrations_one_per_player",
      "registrations_one_per_team",
      "match_results_registration_key",
    ]) {
      assert.ok(names.has(required), `missing constraint ${required}`);
    }
    assert.ok(rows.some((r) => r.contype === "f"), "no foreign keys declared");
  });

  it("enforces one pending UID request per player and one current legal version per type", async () => {
    const { rows } = await client.query<{ indexname: string }>(
      "select indexname from pg_indexes where schemaname = 'public'",
    );
    const names = rows.map((r) => r.indexname);
    assert.ok(names.includes("uid_change_requests_one_pending_per_player"));
    assert.ok(names.includes("legal_document_one_current_per_type"));
    assert.ok(names.includes("team_members_one_leader_per_team"));
  });

  it("gives every SECURITY DEFINER function a pinned empty search_path", async () => {
    const { rows } = await client.query<{ proname: string; proconfig: string[] | null }>(
      `select p.proname, p.proconfig
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prosecdef`,
    );
    assert.ok(rows.length > 0);
    for (const r of rows) {
      assert.ok(
        (r.proconfig ?? []).includes('search_path=""'),
        `${r.proname} is SECURITY DEFINER without search_path=""`,
      );
    }
  });

  it("seeds the draft legal versions as NON-current placeholders (drafts cannot be accepted)", async () => {
    const { rows } = await client.query<{ document_type: string; status: string; is_current: boolean }>(
      "select document_type, status, is_current from public.legal_document_versions order by document_type",
    );
    assert.deepEqual(rows.map((r) => r.document_type), ["privacy", "terms"]);
    for (const r of rows) {
      assert.equal(r.status, "draft", "legal seeds must be labelled as drafts");
      assert.equal(r.is_current, false, "a draft must never be marked current");
    }
  });

  it("applies the publication-gate and RLS auto-enable hardening migrations in order", () => {
    const names = migrationFiles().map((f) => f.split("/").pop());
    assert.ok(names.includes("20261218100400_publish_gated_legal_versions.sql"));
    assert.ok(names.includes("20261218100500_harden_rls_auto_enable.sql"));
    assert.deepEqual(names, [...names].sort(), "migrations must run in filename order");
  });

  it("enforces at the database level that a current legal version must be published", async () => {
    await assert.rejects(
      client.query(
        `insert into public.legal_document_versions (document_type, version, title, status, is_current)
         values ('terms', 'sneaky-draft-2026', 'Sneaky draft marked current', 'draft', true)`,
      ),
      /legal_current_must_be_published/,
    );
  });
});
