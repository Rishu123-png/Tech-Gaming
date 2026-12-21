# Milestone 5: admin dashboard

Status: built on the branch, **not merged, not deployed**. Staging has most of the database objects applied
already (see "Staging drift"). The follow-up migration `20261221113900` is **not applied to staging yet**.

## Access

- Every `/admin` route is gated in three places: the proxy (fast redirect), `src/app/admin/layout.tsx`
  (authoritative page gate, shows "Access denied" to non-admins) and every RPC / RLS policy / server action,
  which checks `public.is_admin()` in the database.
- Admin status = `profiles.role = 'admin'` and `account_status = 'active'`. Nothing assigns or changes roles.
- The export route checks admin access before reading data and returns 403 otherwise.

## Pages

| Route | Purpose | Data source |
| --- | --- | --- |
| `/admin` | Overview counts, status bars, recent tournaments and registrations | `get_admin_dashboard_overview()`, `tournaments`, `list_admin_registrations` |
| `/admin/tournaments` | List with search (`q`), status, format, sort, direction, pagination | `tournaments` (admin RLS) |
| `/admin/tournaments/new`, `/admin/tournaments/[id]` | Create and edit with validation. Game is fixed to `free_fire`, entry fee to `free`. No delete. Format is locked once entries exist. | `tournaments` insert/update |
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

- Tournament INSERT and UPDATE are audited by the database trigger `audit_admin_tournament_change`. The
  frontend never inserts those rows.
- `record_admin_audit_event` is used only for `registrations.exported`. The follow-up migration rejects every
  other action string, so an admin cannot write invented audit rows.

## RPC and table contract (what the frontend reads)

- `get_admin_dashboard_overview()` returns `{ tournaments: {total, draft, upcoming, live, completed, cancelled},
  registrations: {total, submitted, confirmed, rejected, withdrawn, solo, squad}, players: {total, active, suspended} }`.
- `list_admin_registrations(p_tournament_id, p_format, p_status, p_search, p_limit, p_offset)` returns the row
  fields listed in `src/lib/admin/queries.ts` (`AdminRegistrationRow`). It has no total count; the page
  requests one extra row to learn whether a next page exists. Its status filter accepts `withdrawn` only.
- No missing fields were found for the list, the overview or the audit page.

## Staging drift (must be reconciled before merge)

Staging `emmtcryfxdoqrtdksmwy` has migrations `20261221113922_milestone_5_tournament_audit_trigger` and
`20261221113933_milestone_5_admin_dashboard_overview` applied, but **no files for them exist in this repo**.
Their definitions are kept verbatim in `tests/db/fixtures/staging-admin-objects.sql`, checked by md5 fingerprint.
The fixture is applied only by the local test harness.

Staging also has the M5 policy `profiles_admin_select`, which recurses (see below). Migration
`20261221113900_milestone_5_admin_rls_recursion_and_grants.sql` fixes it, and it has **not been applied to
staging**. It must be applied before any non-admin player signs in on staging.

### The recursion bug (found by the DB tests, fixed in 20261221113900)

`profiles_admin_select` called `is_admin()`. `is_admin()` is SECURITY INVOKER (kept that way by
20261221100925) and reads `profiles`, so the policy re-entered itself. Every query that touched `profiles`,
`registrations` or `admin_audit_logs` as a non-admin failed with `stack depth limit exceeded`. The fix moves the
profile-policy check to `current_user_is_active_admin()`, a SECURITY DEFINER helper with an empty search_path.

Staging currently has **no non-admin profiles**, so the bug cannot be triggered there yet. It would break the
first player who signs in.

## Tests (actual results at the time of writing)

- Unit: `npm run test:unit`, 172/172 pass.
- DB: `npm run test:db` against local PostgreSQL 17.6, 326/326 pass. Milestone 5 file
  `tests/db/milestone-5-admin.test.ts`: 26/26. Several older rollback tests now stop before the M5 migrations
  (`stopBefore: "20261221113523"`), because they test the M4 rollback chain.
- Lint: 0 errors, 3 pre-existing warnings. Typecheck: passes. Build (`npm run build:e2e`): passes.
- MOCK e2e: `npx playwright test`, 139 passed, 2 skipped (existing mobile-only skips). The admin spec
  `tests/e2e/admin-dashboard.spec.ts` is MOCK-only: 21/21 across the mobile-390, tablet-820 and desktop-1440 projects.
  MOCK means the in-memory server in `tests/e2e/mock-admin.mjs` and `mock-registration.mjs`, not the database.
- Screenshots: `docs/screenshots/m5-admin/` (overview, tournaments list and create errors, registrations list and
  detail, audit empty and export states, at all three viewports).

Browser: Playwright's own Chromium could not be downloaded in the sandbox, so the tests ran on a Chromium build
from the `@sparticuz/chromium` npm package.

## Not done / follow-ups

- Excel export (`.xlsx`) is not implemented. The CSV is the only export.
- Migrations `20261221113922` and `20261221113933` should be added to the repo, and the fixture removed, once
  they are confirmed as byte-identical to staging.
- Applying `20261221113900` to staging needs a separate, explicit go-ahead.
