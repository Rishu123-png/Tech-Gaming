# Real integration environment (Milestone 4)

Status: **not running in this environment.** Real PostgreSQL tests pass. Real GoTrue, PostgREST and browser
integration have not run. Mock backend results (`tests/e2e/mock-*`) are never reported as real integration.

## What was checked (Round 22)

| Component | Result |
|---|---|
| Docker / Supabase CLI | Not installed. Docker is not available in the sandbox. |
| PostgreSQL | Real server available for `test:db` (local only). Client `psql` and server tools are not on PATH. |
| PostgREST | No binary. Source is Haskell, and no GHC is available. GitHub release assets and the npm/PyPI registries carry no binary. |
| GoTrue | No binary. Source is on GitHub, but building needs Go modules from `proxy.golang.org`, which is unreachable. A PyPI `go-bin` toolchain exists, but module fetching still fails. |
| Hosted Supabase | One project exists (`tech-gamer`, ACTIVE_HEALTHY). It is the production database. It is not used for tests. |
| Staging project | **Exists (Round 23/24):** `tech-gamer-staging`, ref `emmtcryfxdoqrtdksmwy`, ap-south-1, PostgreSQL 17.12. Production `tech-gamer` is separate and was not used. |
| `@supabase/lite` (npm) | Not used. It is a SQLite reimplementation, not the real stack. |

## Why this blocks real integration

Real integration needs the HTTP layer that the app actually calls: PostgREST (role switching from JWT claims, schema
exposure and grants) and GoTrue (token issuance and expiry). Direct SQL tests as the `authenticated` role
cover RLS and RPC logic, but not the HTTP and JWT layers.

## Round 24: staging state and verification (sandbox-only evidence)

Migrations. All 17 files in `supabase/migrations/` (`20261218100000` to `20261218101600`) were applied to
`tech-gamer-staging` through the Supabase connector. The stored statement body of each migration on staging was
compared with the repo file by MD5. All 17 match byte for byte. Migration `100800` needed one comment line
restored to match what staging ran. No executable SQL was changed.

Version numbers differ. Staging assigned `20261221100750` to `20261221101233` (server time), in the same order.
The repo filenames use `20261218…`. Any tool that compares filename versions with `supabase_migrations` (for example
`supabase db push`) will report drift. Reconcile before using the CLI against staging.

Local checks (isolated worktree, PostgreSQL 17.12, the same version as staging):
lint 0 · typecheck 0 · unit 138/138 · `db:check` 10/10 · `test:db` 289/289 · build 0 · build:e2e 0 ·
**MOCK** e2e 118 passed, 2 skipped (Chromium 131 from the npm package `@sparticuz/chromium`).

Not real integration. Real GoTrue, PostgREST and browser-to-staging tests have **not** run. The sandbox cannot reach
`*.supabase.co` or `api.supabase.com` (curl exit 35). The mock e2e suite above is not real integration.

Supabase advisors. The Supabase connector has no advisor tool, and the sandbox has no direct API route, so the
Supabase security and performance advisors have not run. Read-only SQL approximations on staging found:

- **Blocker (security):** `public.public_player_profiles` is an auto-updatable view owned by `postgres`, with no
  `security_invoker`. It selects from `player_directory`. `anon` and `authenticated` both hold INSERT, UPDATE,
  DELETE, TRUNCATE, REFERENCES and TRIGGER on it. Migration `101300` removed only SELECT. A write through the view
  runs as the owner and would bypass the base table's RLS. The local test suite passes only because the local
  PostgreSQL has no Supabase default privileges. A fix needs a new forward migration (for example
  `revoke all on public.public_player_profiles from anon, authenticated`) and a test that runs with the Supabase default
  privileges applied. Not applied in Round 24.
- Ten foreign keys have no leading index (performance advisor, lower severity):
  `terms_acceptances_version_fk`, `uid_change_requests_reviewed_by_fkey`, `registration_consents_team_id_fkey`,
  `registration_consents_player_id_fkey`, `registration_events_tournament_id_fkey`, `registration_events_actor_id_fkey`,
  `withdrawal_requests_tournament_id_fkey`, `withdrawal_requests_team_id_fkey`, `withdrawal_requests_requested_by_fkey`,
  `withdrawal_decisions_player_id_fkey`.
- `get_public_standings` is `SECURITY DEFINER` and executable by `anon`. This is intended (public read).
- Every public table has RLS enabled. No function without a fixed `search_path` was found.

## Staging plan (reproducible, not yet run)

Prerequisites, all need owner authorization:
1. A new, isolated **staging** Supabase project (not `tech-gamer`), on a non-production plan, with its own DB password
   kept in the owner's secret store. Never committed. Hosted migrations are applied to staging only, after review.
2. Or a Docker host with the official `supabase/postgres`, `supabase/gotrue` and `postgrest/postgrest` images, and a
   pinned compose file. The compose file is not yet written, and it cannot be validated in this sandbox.

Steps once available:
1. Apply `supabase/migrations/` in order to a fresh database (the harness already does this on local PostgreSQL).
2. Start PostgREST and GoTrue against it, with the same JWT secret.
3. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` for a local `next start`. The anon key is public.
   The service-role key must never reach client code or the repository.
4. Run the browser suite (`tests/e2e`) against the real stack, and label results "REAL" separately from MOCK.
5. Check that the unavailable-service path shows the generic message, and that an expired session redirects to login.

## Authorization needed before any of this

- Permission to create a staging project (or an isolated branch), and its region and plan.
- Permission to apply migrations to that staging project only.
- A GitHub Actions or Docker host, if CI is wanted. Nothing has been pushed or changed in CI.

Production (`tech-gamer`) is not to be used for tests, migrations, or any write.
