# Milestone 5: admin dashboard

Status: built on branch `arena/2848953b-tech-gaming`, PR #3 open. **Not merged, not deployed.**

Production `zmoahefcqjbfjtjlhggc` has the Milestone 5 database objects applied (verified 2026-12-21, see "Production"),
but the website code is **not deployed to production** yet; the owner chose to keep PR #3 open.

Staging `emmtcryfxdoqrtdksmwy` has every Milestone 5 migration in this repo applied except `20261221121200`, which is
pending approval. The migration history and the repo file names now match (see "Migration set"). Staging was checked read-only: the definitions of the admin
objects match the md5 values that the repo-built objects produce.

## Access

- Every `/admin` route is gated in three places: the proxy (fast redirect), `src/app/admin/layout.tsx`
  (authoritative page gate, shows "Access denied" to non-admins) and every RPC / RLS policy / server action,
  which checks `public.is_admin()` (or `current_user_is_active_admin()` for the profiles policy) in the database.
- Admin status = `profiles.role = 'admin'` and `account_status = 'active'`. Roles change only through database
  functions: `admin_create_organiser`, `admin_set_organiser_status` and `admin_remove_organiser` (Master Admin only),
  and `designate_master_admin` (database owner only, never called by the app). See `docs/M5_ROLES_AND_OWNERSHIP.md`
  and `docs/ADMIN_DESIGNATION_RUNBOOK.md`. The Master Admin's organiser identity is created by the designation, and
  the admin tournament actions set `organiser_id` from it (`current_organiser_id()`), because every tournament needs an
  owner.
- The export route checks admin access before reading data and returns 403 otherwise.

## Pages

| Route | Purpose | Data source |
| --- | --- | --- |
| `/admin` | Overview counts, status bars, recent tournaments and registrations | `get_admin_dashboard_overview()`, `tournaments`, `list_admin_registrations` |
| `/admin/tournaments` | List with search (`q`), status, format, sort, direction, pagination | `tournaments` (admin RLS) |
| `/admin/tournaments/new`, `/admin/tournaments/[id]` | Create and edit with validation. Game is fixed to `free_fire`, entry fee to `free`. No delete. Format is locked once entries exist. | `tournaments` insert/update (audited by trigger) |
| `/admin/registrations` | Table with tournament, format, status, search (`q`) filters and pagination | `list_admin_registrations` RPC only |
| `/admin/registrations/[id]` | Read-only detail | `registrations` + nested `profiles`, `tournaments`, `teams` (admin RLS) |
| `/admin/registrations/export` | CSV of the same filtered rows, all pages, refuses above the row limit | `list_admin_registrations` (same RPC and filter parser) |
| `/admin/audit` | Read-only audit log: action, target type, date range, pagination | `admin_audit_logs` (admin RLS) |

No email, date of birth or auth data is requested or shown. The CSV has 12 columns: registration id,
tournament title/slug/status, format, registration status, registered time (UTC), public player id, player
name, Free Fire IGN and UID, team name. Instagram and Kick handles are not exported.

CSV cells starting with `= + - @`, tab or CR are prefixed with an apostrophe. Fields with commas, quotes or
line breaks are quoted. A UTF-8 BOM is written for Excel. **Excel (.xlsx) export is not implemented.**

## Audit trail

- Tournament INSERT and UPDATE are audited by the trigger `audit_admin_tournament_change`. The frontend never
  inserts those rows. The trigger refuses any write that is not from an active admin session, so the admin
  tournament writes are the only way to change tournaments from the app.
- `record_admin_audit_event` is used only for `registrations.exported`. Migration `20261221121120` rejects every
  other action string, so an admin cannot write invented audit rows.

## RPC and table contract (what the frontend reads)

- `get_admin_dashboard_overview()` returns `{ tournaments: {total, draft, upcoming, live, completed, cancelled},
  registrations: {total, submitted, confirmed, rejected, withdrawn, solo, squad}, players: {total, active, suspended} }`.
- `list_admin_registrations(p_tournament_id, p_format, p_status, p_search, p_limit, p_offset)` returns the row
  fields listed in `src/lib/admin/queries.ts` (`AdminRegistrationRow`). It has no total count; the page
  requests one extra row to learn whether a next page exists. Its status filter accepts `withdrawn` only.
- No missing fields were found for the list, the overview or the audit page.

## Migration set

| Repo file | Staging history version | Production | Status |
| --- | --- | --- | --- |
| `20261221113523_milestone_5_admin_audit_foundation.sql` | 20261221113523 | `20261221122558` (combined with read policies, see note) | applied |
| `20261221113611_milestone_5_admin_read_policies.sql` | 20261221113611 | (in `20261221122558`) | applied |
| `20261221113658_milestone_5_admin_tournament_write_policies.sql` | 20261221113658 | `20261221122611` | applied |
| `20261221113813_milestone_5_admin_registration_search.sql` | 20261221113813 | `20261221122618` | applied |
| `20261221113922_milestone_5_tournament_audit_trigger.sql` | 20261221113922 | `20261221122624` | applied before the repo had the file; content matches staging (md5) |
| `20261221113933_milestone_5_admin_dashboard_overview.sql` | 20261221113933 | `20261221122651` | applied before the repo had the file; content matches staging (md5) |
| `20261221121120_milestone_5_admin_rls_recursion_and_grants.sql` | 20261221121120 | `20261221122659` | applied (the file was first named 20261221113900; the repo name now matches the staging version. Only comments changed.) |
| `20261221121200_milestone_5_audit_trigger_function_grants.sql` | not yet recorded | `20261221122703` | **pending**: revokes EXECUTE on the trigger function. Staging already has no EXECUTE for anon, authenticated or PUBLIC, so this is a no-op there. Record it only with your go-ahead. |

Production note: production history has `20261221122558` for the foundation file and the read-policy file together
(the foundation was submitted with the read-policy SQL in one call). The objects match the repo; the history does not
split them. The two staging-only migrations (`113922`, `113933`) were submitted to production from the repo files.
Production function bodies were checked by object presence and grants, not by md5 against the repo.

## Production (verified 2026-12-21)

- 7 Milestone 5 history entries (`20261221122558` to `20261221122703`), 0 profiles, 0 tournaments, 0 registrations,
  0 audit rows before and after.
- Admin read and write policies, tournament audit trigger, `list_admin_registrations`, `get_admin_dashboard_overview`
  (authenticated only), `record_admin_audit_event` (anon revoked), `current_user_is_active_admin()` present.
- `is_admin()` remains SECURITY INVOKER. Trigger function has no client EXECUTE.
- Live website: Milestone 5 pages are not deployed to production yet.

The two staging-only migrations were never re-applied to staging. Their files reproduce the staging definitions, and the
DB test checks the md5 values of the repo-built objects against staging.

## Recursion bug (found by the DB tests, fixed in 20261221121120)

`profiles_admin_select` called `is_admin()`. `is_admin()` is SECURITY INVOKER (kept that way by
20261221100925) and reads `profiles`, so the policy re-entered itself. Every query that touched `profiles`,
`registrations` or `admin_audit_logs` as a non-admin failed with `stack depth limit exceeded`. The fix moves the
profile-policy check to `current_user_is_active_admin()`, a SECURITY DEFINER helper with an empty search_path.
Staging has this fix applied (verified read-only): `profiles_admin_select` uses `current_user_is_active_admin()`.

## Test harness note

`freshDatabase()` disables the audit trigger by default, because most suites seed tournaments as the superuser.
Those writes are refused by design on staging too. `tests/db/milestone-5-admin.test.ts` passes
`keepAuditTrigger: true` and tests the trigger directly.

## Tests (actual results at the time of writing)

- Unit: `npm run test:unit`, 172/172 pass.
- DB: `npm run test:db` against local PostgreSQL 17.6, 327/327 pass. Milestone 5 file
  `tests/db/milestone-5-admin.test.ts`: 27/27, including the md5 comparison with staging and the trigger-function grant check.
- Lint: 0 errors, 3 pre-existing warnings. Typecheck passes.
- MOCK e2e (re-run 2026-12-21 on the pushed commit `2360536`): `npx playwright test` 139 passed, 2 skipped (existing
  skips), exit 0. The admin spec `tests/e2e/admin-dashboard.spec.ts` is MOCK-only: 21/21 across
  mobile-390, tablet-820 and desktop-1440. MOCK means the in-memory server in `tests/e2e/mock-admin.mjs` and
  `mock-registration.mjs`, not the database.
- Screenshots: `docs/screenshots/m5-admin/`.

Browser: Playwright's own Chromium could not be downloaded in the sandbox, so the tests ran on a Chromium build
from the `@sparticuz/chromium` npm package, with its bundled NSS libraries (`al2023.tar.br`) on `LD_LIBRARY_PATH`.

## Not done / follow-ups

- Excel export (`.xlsx`) is not implemented. The CSV is the only export.
- Record `20261221121200` on staging when you approve it. It changes nothing there.
