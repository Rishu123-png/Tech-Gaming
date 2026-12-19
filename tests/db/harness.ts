import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");
const migrationsDir = join(repoRoot, "supabase", "migrations");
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
export async function freshDatabase(): Promise<pg.Client> {
  const admin = new pg.Client({ connectionString: adminUrl() });
  await admin.connect();
  try {
    await admin.query(`drop database if exists ${TEST_DB_NAME} with (force)`);
    await admin.query(`create database ${TEST_DB_NAME}`);
  } finally {
    await admin.end();
  }

  const client = new pg.Client({ connectionString: withDatabase(adminUrl(), TEST_DB_NAME) });
  await client.connect();
  await client.query(readFileSync(authStubPath, "utf8"));
  for (const file of migrationFiles()) {
    try {
      await client.query(readFileSync(file, "utf8"));
    } catch (err) {
      throw new Error(`Migration failed: ${file.split("/").pop()}: ${(err as Error).message}`);
    }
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

/** Standard onboarding metadata for a signup, using the current legal versions. */
export function onboardingMeta(name: string, dob: string, guardian = false): Record<string, unknown> {
  return {
    tg_player_name: name,
    tg_date_of_birth: dob,
    tg_terms_version: "draft-2026-12",
    tg_privacy_version: "draft-2026-12",
    tg_guardian_consent: guardian,
  };
}
