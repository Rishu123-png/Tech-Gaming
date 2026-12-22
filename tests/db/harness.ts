import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { createHash, randomBytes } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");
export const migrationsDir = join(repoRoot, "supabase", "migrations");
const authStubPath = join(here, "fixtures", "supabase-auth-stub.sql");

export const TEST_DB_NAME = "tech_gamer_test";

/** Connection string for a maintenance database on a local/test Postgres. Never a production URL. */
function adminUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is not set. Point it at a LOCAL Postgres maintenance database, " +
        "e.g. postgres://postgres@127.0.0.1:5432/postgres. See docs/DATABASE_TESTING.md.",
    );
  }
  const parsed = new URL(url);
  if (!["127.0.0.1", "localhost", "::1"].includes(parsed.hostname) && process.env.TEST_DATABASE_ALLOW_REMOTE !== "yes") {
    throw new Error("Refusing to run database tests against a non-local host. Set TEST_DATABASE_ALLOW_REMOTE=yes only for a disposable test database.");
  }
  return url;
}

function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

export function migrationFiles(): string[] {
  return readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => join(migrationsDir, f));
}

/** Creates a fresh test database, installs the Supabase auth stub and applies every migration in order. */
export async function freshDatabase(
  opts: { database?: string; stopBefore?: string; keepAuditTrigger?: boolean } = {},
): Promise<pg.Client> {
  const database = opts.database ?? TEST_DB_NAME;
  const admin = new pg.Client({ connectionString: adminUrl() });
  await admin.connect();
  try {
    await admin.query(`drop database if exists ${database} with (force)`);
    await admin.query(`create database ${database}`);
  } finally {
    await admin.end();
  }

  const client = new pg.Client({ connectionString: withDatabase(adminUrl(), database) });
  await client.connect();
  await client.query(readFileSync(authStubPath, "utf8"));
  // `stopBefore` applies only the migrations that sort before the given prefix (used by upgrade tests).
  const files = migrationFiles().filter((f) => !opts.stopBefore || f.split("/").pop()! < opts.stopBefore);
  for (const file of files) {
    try {
      await client.query(readFileSync(file, "utf8"));
    } catch (err) {
      throw new Error(`Migration failed: ${file.split("/").pop()}: ${(err as Error).message}`);
    }
  }
  // The audit trigger on public.tournaments refuses any write that is not from an active admin session (as on
  // staging). Most suites seed tournaments as the superuser, so the trigger is disabled here unless a suite asks
  // for it (keepAuditTrigger). tests/db/milestone-5-admin.test.ts keeps it on and tests it directly.
  if (!opts.keepAuditTrigger) {
    await client.query(`do $$ begin if exists (select 1 from pg_trigger where tgname = 'audit_admin_tournament_change') then
      alter table public.tournaments disable trigger audit_admin_tournament_change; end if; end $$`);
  }
  return client;
}

/**
 * Runs `fn` inside a transaction that is always rolled back.
 * `role` = "anon" | "authenticated" | "service_role" | "postgres".
 * For player roles, `uid` becomes auth.uid() via the JWT claim, as PostgREST would set it.
 */
export async function asRole<T>(
  client: pg.Client,
  opts: { role: "anon" | "authenticated" | "postgres"; uid?: string },
  fn: (q: (sql: string, params?: unknown[]) => Promise<pg.QueryResult>) => Promise<T>,
): Promise<T> {
  await client.query("begin");
  try {
    if (opts.role !== "postgres") {
      await client.query(`set local role ${opts.role}`);
    }
    const claims = JSON.stringify({ sub: opts.uid ?? null, role: opts.role === "anon" ? "anon" : "authenticated" });
    await client.query("select set_config('request.jwt.claims', $1, true)", [claims]);
    return await fn((sql, params) => client.query(sql, params));
  } finally {
    await client.query("rollback");
  }
}

/** Runs `fn` in a transaction as the database owner and rolls back, leaving no test data behind. */
export async function inRollback<T>(client: pg.Client, fn: (q: (sql: string, params?: unknown[]) => Promise<pg.QueryResult>) => Promise<T>): Promise<T> {
  await client.query("begin");
  try {
    return await fn((sql, params) => client.query(sql, params));
  } finally {
    await client.query("rollback");
  }
}

/** Creates an auth user (as the owner, the way Supabase Auth does) and returns its id. */
export async function createAuthUser(
  q: (sql: string, params?: unknown[]) => Promise<pg.QueryResult>,
  opts: { email: string; verified?: boolean; meta?: Record<string, unknown> },
): Promise<string> {
  const res = await q(
    `insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
     values ($1, case when $2::boolean then now() else null end, $3::jsonb)
     returning id`,
    [opts.email, opts.verified ?? true, JSON.stringify(opts.meta ?? {})],
  );
  return res.rows[0].id as string;
}

/**
 * TEST-ONLY legal fixture. Not legal text. Inserted as a PUBLISHED, current version for
 * the test database only, the way the owner would publish a reviewed version.
 */
export const TEST_LEGAL_VERSION = "test-legal-2026-12";

/** Publishes the TEST fixture as the current Terms and Privacy versions (owner context). */
export async function publishTestLegalVersions(q: (sql: string, params?: unknown[]) => Promise<pg.QueryResult>): Promise<void> {
  await q("update public.legal_document_versions set is_current = false where is_current");
  await q(
    `insert into public.legal_document_versions (document_type, version, title, status, is_current, published_at)
     values ('terms', $1, 'TEST fixture: Terms (not legal text)', 'published', true, now()),
            ('privacy', $1, 'TEST fixture: Privacy (not legal text)', 'published', true, now())`,
    [TEST_LEGAL_VERSION],
  );
}

/** A new guardian token: 32 random bytes, base64url (43 characters), as the app generates it. */
export function newGuardianToken(): string {
  return randomBytes(32).toString("base64url");
}

/** SHA-256 hex of the token, as stored in guardian_consents.token_hash. */
export function guardianTokenHash(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Signup metadata for an applicant aged 13-17: the guardian's email and the token hash. No checkbox-only path. */
export function minorMeta(name: string, dob: string, guardian: { email: string; token: string }): Record<string, unknown> {
  return {
    ...onboardingMeta(name, dob, false),
    tg_guardian_email: guardian.email,
    tg_guardian_token_hash: guardianTokenHash(guardian.token),
  };
}

/** Confirms a guardian link as the signed-out (anon) role, and commits it. Used by fixtures. */
export async function confirmGuardianAsAnon(client: pg.Client, token: string): Promise<void> {
  await client.query("begin");
  try {
    await client.query("set local role anon");
    await client.query("select public.confirm_guardian_consent($1)", [token]);
    await client.query("commit");
  } catch (err) {
    await client.query("rollback");
    throw err;
  }
}

/** Standard onboarding metadata for a signup, using the current (published, test) legal versions. */
export function onboardingMeta(name: string, dob: string, guardian = false): Record<string, unknown> {
  return {
    tg_player_name: name,
    tg_date_of_birth: dob,
    tg_terms_version: TEST_LEGAL_VERSION,
    tg_privacy_version: TEST_LEGAL_VERSION,
    tg_guardian_consent: guardian,
  };
}
