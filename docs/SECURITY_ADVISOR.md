# Security advisor remediation (migration `20261218100600`)

Status: **prepared, not applied to hosted Supabase.** Applying it to production needs owner review first.

## What was reported

The Supabase advisor reported:

| Level | Lint | Object | Decision |
|---|---|---|---|
| ERROR | `security_definer_view` | `public.public_player_profiles` | **Fixed.** The view is now `security_invoker = true`. |
| WARN | `authenticated_security_definer_function_executable` | `public.current_player_is_verified()` | **Fixed.** Now SECURITY INVOKER. |
| WARN | same | `public.is_admin()` | **Fixed.** Now SECURITY INVOKER. |
| WARN | same | `public.set_my_free_fire_uid(text)` | **Kept as DEFINER, by design.** See below. |
| WARN | same | `public.request_free_fire_uid_change(text, text)` | **Kept as DEFINER, by design.** |
| WARN | same | `public.complete_my_onboarding(text, date, text, text, boolean)` | **Kept as DEFINER, by design.** |

We reproduced these findings locally by running the open-source Splinter rule set (the rules behind the Supabase advisor) against the six original migrations. The results matched the reported findings. This is not the hosted advisor, so **re-run the advisor on the hosted project after applying** to confirm.

## Why the three RPCs stay SECURITY DEFINER

They are the only write path for the protected columns (Free Fire UID, onboarding completion, UID change requests). Clients have no table write grants for those columns, so the function owner has to do the write. Each function:

- pins `search_path = ''` and fully qualifies every object;
- raises `NOT_AUTHENTICATED` when `auth.uid()` is null, and works only on the caller's own row (no user-id parameter);
- is granted EXECUTE to `authenticated` only. `anon` and `public` have none;
- is covered by `tests/db/security-advisor.test.ts`, which asserts the exact set of definer functions that signed-in users can run.

The advisor will keep showing these three as warnings. That is intentional. Revoking EXECUTE would remove the feature. Converting them to invoker would require client write access to the protected columns, which the product rules forbid.

## What changed in the schema

1. **`profiles.email_verified_at`** (new, client-read, not client-writable). Copied from `auth.users.email_confirmed_at`:
   - backfilled for existing rows;
   - set by a new `BEFORE INSERT` trigger on `profiles`;
   - kept in sync by a new `AFTER INSERT OR UPDATE OF email_confirmed_at` trigger on `auth.users`.
   Column grants revoke any client insert or update of this column.
2. **`current_player_is_verified()`** reads `profiles.email_verified_at`, and is SECURITY INVOKER. It no longer needs `auth.users`.
3. **`is_admin()`** is SECURITY INVOKER. It reads only the caller's own row.
4. **`player_directory`** (new table). Holds `public_id`, `player_name`, `free_fire_ign` for active, onboarded players only. A trigger keeps it in step with `profiles` on insert, update and delete. Clients get column-level SELECT on the three public columns only. The auth user id is never readable by clients.
5. **`public_player_profiles`** is recreated as `security_invoker = true`, reading `player_directory`. Same three columns as before.
6. Explicit `REVOKE`/`GRANT` on EXECUTE for every function listed above.

### Why a separate directory table

The old view ran as its owner, so anonymous visitors could read it without access to `profiles`. A SECURITY INVOKER view needs SELECT on `profiles`. `profiles` must stay private, and `authenticated` reads other players' rows through the same table grant. Column grants apply to every row, so opening public columns would expose private columns too. The narrow table avoids that.

### Event triggers

Nothing existing was disabled or modified. The migration adds three triggers (`profiles_fill_email_verified`, `sync_profile_email_verified` on `auth.users`, `profiles_sync_player_directory`). It does not touch `on_auth_user_created` or any event trigger. `rls_auto_enable` (migration `100500`) is unchanged.

## Not changed (remaining advisor items)

- **`auth_rls_initplan` (7 WARN, PERFORMANCE)**: policies call `auth.uid()` directly, not `(select auth.uid())`. It is not a security issue. Fix it in a later migration.
- **`unindexed_foreign_keys` (2 INFO)** and **`unused_index` (INFO)**: informational, no action.
- The Supabase Auth dashboard settings (email confirmation, OAuth providers) are outside this migration.

## Verification

| Check | Result |
|---|---|
| Local Splinter on the original six migrations | ERROR 1 (view), WARN 12 (5 definer-function, 7 `auth_rls_initplan`) |
| Local Splinter after `100600` | ERROR 0, WARN 10 (3 intentional definer RPCs, 7 `auth_rls_initplan`) |
| DB suite (`npm run test:db`), local PostgreSQL 16.2 | 107 / 107 pass (88 existing + 19 new in `tests/db/security-advisor.test.ts`) |
| Mutation: directory grant widened to whole table | caught (2 failures) |
| Mutation: `auth.users` sync trigger removed | caught (2 failures) |

**Hosted Supabase: not tested.** No connection was made, and the hosted advisor was not run.

## How to apply (after owner approval)

1. Confirm `20261218100500` is already applied, or that it applies cleanly.
2. Run `20261218100600_security_advisor_remediation.sql` in the SQL Editor, as one file, in one run. Stop at the first error.
3. Re-run the advisor on the hosted project. Expect 0 ERROR, and only the three intentional definer-RPC warnings.
4. Smoke-test as a signed-in player (own profile readable, UID set/request still works) and as an anonymous visitor (the leaderboard view returns active players only, and `profiles` is not readable).
