# Database and security tests

These tests run the real migrations in `supabase/migrations/` against a **local, disposable PostgreSQL**.
They also load `tests/db/fixtures/supabase-auth-stub.sql`, which recreates the parts of Supabase that the
migrations depend on (the `anon`, `authenticated` and `service_role` roles, the `auth.users` table, `auth.uid()`
and Supabase's default grants). That fixture is for tests only and must never be applied to a Supabase project.

## Run

```bash
# Any local Postgres 15+ works. Example with Docker:
docker run --rm -d --name tg-pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16
export TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres

npm run test:db        # migrations, RLS, ownership, Player IDs, UID workflow
```

The runner drops and recreates a database called `tech_gamer_test` on each run. It refuses non-local hosts unless
`TEST_DATABASE_ALLOW_REMOTE=yes` is set, and that flag must only be used with a disposable database.

## What is covered (88 checks)

| Area | Examples |
| --- | --- |
| Migrations | Applied in order, every required table exists, RLS enabled on every table, UUID primary keys, unique and foreign-key constraints, a pinned `search_path` on every SECURITY DEFINER function, draft legal seeds are non-current, and a current version must be published |
| RLS and ownership | A player reads and edits only their own profile, cross-user reads return nothing, cross-user updates change zero rows, anonymous visitors cannot read private tables |
| Privilege escalation | A player cannot change `role`, `account_status`, `public_id`, `free_fire_uid`, `date_of_birth`, `id` or `onboarding_completed_at`, even with a widened grant (the trigger guard still blocks it) |
| Account state | Unverified and suspended accounts cannot edit profiles or set UIDs |
| Legal acceptance | Only PUBLISHED, current versions accepted; DRAFT placeholders refused at signup and onboarding (also when the constraint is removed, via the function check); published text immutable; retired versions stop new acceptances; under-13 refused, under-18 needs guardian consent; acceptance records append-only |
| rls_auto_enable() | On a simulated hosted state: client EXECUTE removed by migration, the event trigger still enables RLS on new tables |
| Player IDs | Format `TG-XXXXXX`, 1,000-account uniqueness batch, duplicate rejection, collision retry, bounded retries |
| UID workflow | First UID set once, changes need a pending request, one pending request at a time, clients cannot approve or edit requests, reviewed requests are final |
| Squads and registrations | Members see only their own team and entries, clients cannot write them, snapshots survive later IGN changes |

## Mutation check

The suite was checked against deliberately weakened policies (for example, a profile read policy of `using (true)`).
In the publication gate, removing the published-status check from `apply_onboarding` is caught by the defence-in-depth test. Removing the status check alone is not caught while the constraint and draft non-current seed are present, because those two layers already block drafts. The defence-in-depth test covers the function check on its own.
The cross-user read then returned another player's row, which is the failure these tests are meant to catch.
