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

## Staging state and verification (Round 25)

**Migrations on `tech-gamer-staging`: 18 applied, verified.** The 17 chain migrations were renamed in the repo to the
server-assigned versions below. The 18th migration, `20261221105626_revoke_public_player_profiles_client_writes`,
is applied on staging. Its stored statement (1069 chars, MD5 `f4a499dc515d75a54362fa7adc514a5b`) matches the repo file
byte for byte. Verification: `supabase_migrations.schema_migrations` on staging has 18 rows. For every row, the name
and the MD5 of the stored statement equal the local file (18 of 18 exact).

| Staging version | Repo file (`supabase/migrations/`) |
|---|---|
| 20261221100750 | `core_schema` |
| 20261221100823 | `functions_and_triggers` |
| 20261221100838 | `rls_and_grants` |
| 20261221100847 | `legal_draft_versions` |
| 20261221100858 | `publish_gated_legal_versions` |
| 20261221100906 | `harden_rls_auto_enable` |
| 20261221100925 | `security_advisor_remediation` |
| 20261221100934 | `directory_requires_verified_email` |
| 20261221100947 | `uid_uniqueness_and_pending_guard` |
| 20261221100954 | `revoke_legal_guard_execute` |
| 20261221101031 | `milestone_4_registration` |
| 20261221101045 | `registration_lifecycle` |
| 20261221101054 | `registration_read_identity` |
| 20261221101131 | `registration_consent_and_hardening` |
| 20261221101206 | `squad_withdrawal_consent` |
| 20261221101223 | `public_standings` |
| 20261221101233 | `player_lookup_limiter` |
| 20261221105626 | `revoke_public_player_profiles_client_writes` |

Rollback scripts were renamed to the same versions (`supabase/rollbacks/R_*`, `docs/sql/rollback-20261221100925.sql`).
Their SQL is unchanged. Only header comments were updated. Migration SQL bodies still cite the old `20261218…`
version strings in comments. Those bodies are immutable once applied, so the comments were left as they are.

**Correction to Round 24.** `public_player_profiles` is `security_invoker = true`. A client write through the view is
checked against the caller's own privileges on `player_directory`. `anon` and `authenticated` hold none there, so the
writes were blocked (`permission denied for table player_directory`). The Round 24 note that a write "would bypass
the base table's RLS" was wrong. The view-level write grants were excess privileges, not a live bypass. They are now
revoked. Client SELECT on the view is also absent, as intended by H1 (migration `20261218101300`, see
`tests/db/security.test.ts`). The owner can still read it.

**Regression coverage.** `tests/db/public-player-profiles-client-writes.test.ts` (11 tests) asserts:
- The test environment installs Supabase-style default table privileges for `anon` and `authenticated`.
- Baseline, before the new migration: those defaults give the view write privileges.
- After the revoke, neither client role holds INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES or TRIGGER.
- Inserts, updates, deletes and truncates through the view are refused for both client roles.
- Client roles cannot read the view (H1). The owner still can. The view's column set is unchanged (no UID, date of birth or contact fields).
- The view keeps `security_invoker=true`.
- Re-applying the revoke leaves the same privilege state and passes its own assertion.

Note: the write-denial behaviour tests would pass even without the revoke, because `security_invoker` already blocks
writes. The privilege-level assertions and the baseline test are what detect the excess grants.

**Local checks, Round 25** (isolated worktree, local PostgreSQL 17.12, the same version as staging):
lint 0 · typecheck 0 · unit 138/138 · `db:check` 10/10 · `test:db` 300/300 · build 0 · build:e2e 0 ·
**MOCK** e2e 118 passed, 2 skipped (Chromium 131 from the npm package `@sparticuz/chromium`).

**Not real integration.** Real GoTrue, PostgREST and browser-to-staging tests have **not** run. The sandbox cannot
reach `*.supabase.co` or `api.supabase.com` (curl exit 35). The MOCK e2e results above are not real integration.

**Supabase advisors: not run.** The Supabase connector has no advisor tool, and the sandbox has no direct API route.
These read-only SQL checks on staging are approximations, not advisor output:
- RLS is enabled on every public table.
- No client role holds a write privilege on any public table or view.
- `anon` and `authenticated` have no privilege on `public_player_profiles`.
- `get_public_standings` is `SECURITY DEFINER` and executable by `anon`. This is intended (public read).
- Public reads by `anon` on `legal_document_versions`, `matches`, `match_results` and `tournaments` are intended.
- Ten foreign keys have no leading index (performance advisor, lower severity):
  `terms_acceptances_version_fk`, `uid_change_requests_reviewed_by_fkey`, `registration_consents_team_id_fkey`,
  `registration_consents_player_id_fkey`, `registration_events_tournament_id_fkey`, `registration_events_actor_id_fkey`,
  `withdrawal_requests_tournament_id_fkey`, `withdrawal_requests_team_id_fkey`, `withdrawal_requests_requested_by_fkey`,
  `withdrawal_decisions_player_id_fkey`.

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
