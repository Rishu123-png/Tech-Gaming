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
| Staging project | **None exists.** |
| `@supabase/lite` (npm) | Not used. It is a SQLite reimplementation, not the real stack. |

## Why this blocks real integration

Real integration needs the HTTP layer that the app actually calls: PostgREST (role switching from JWT claims, schema
exposure and grants) and GoTrue (token issuance and expiry). Direct SQL tests as the `authenticated` role
cover RLS and RPC logic, but not the HTTP and JWT layers.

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
