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
6. Explicit `REVOKE`/`GRANT` on EXECUTE for every function listed above. The three new trigger functions are revoked from `service_role` too, because Supabase's default privileges grant it EXECUTE on new functions.
7. `guard_profile_update()` is re-declared with one extra check: a client change to `email_verified_at` raises `FIELD_NOT_EDITABLE`. This protects the mirror even if a column grant were widened. The auth sync runs as the owner, so it is not affected.
8. The whole migration runs in one transaction (`begin` … `commit`). A failure leaves the database unchanged (tested with an injected error).

### Why a separate directory table

The old view ran as its owner, so anonymous visitors could read it without access to `profiles`. A SECURITY INVOKER view needs SELECT on `profiles`. `profiles` must stay private, and `authenticated` reads other players' rows through the same table grant. Column grants apply to every row, so opening public columns would expose private columns too. The narrow table avoids that.

### Event triggers

Nothing existing was disabled or modified. The migration adds three triggers (`profiles_fill_email_verified`, `sync_profile_email_verified` on `auth.users`, `profiles_sync_player_directory`). It does not touch `on_auth_user_created` or any event trigger. `rls_auto_enable` (migration `100500`) is unchanged.

## Not changed (remaining advisor items)

- **`auth_rls_initplan` (7 WARN, PERFORMANCE)**: policies call `auth.uid()` directly, not `(select auth.uid())`. It is not a security issue. Fix it in a later migration.
- **`unindexed_foreign_keys` (2 INFO)** and **`unused_index` (INFO)**: informational, no action.
- The Supabase Auth dashboard settings (email confirmation, OAuth providers) are outside this migration.
- Three intentional WARN items remain: the three client RPCs, SECURITY DEFINER by design (see the definer review).

## Verification

| Check | Result |
|---|---|
| Local Splinter on the original six migrations | ERROR 1 (view), WARN 12 (5 definer-function, 7 `auth_rls_initplan`) |
| Local Splinter after `100600` | ERROR 0, WARN 10 (3 intentional definer RPCs, 7 `auth_rls_initplan`) |
| DB suite (`npm run test:db`), local PostgreSQL 16.2 | 121 / 121 pass (88 existing + 19 in `security-advisor.test.ts` + 8 in `upgrade-migration-7.test.ts` + 6 in `migration-7-rollout.test.ts`) |
| Mutation: directory grant widened to whole table | caught (2 failures) |
| Mutation: `auth.users` sync trigger removed | caught (2 failures) |
| Mutation: `service_role` revoke removed from trigger functions | caught (1 failure) |
| Mutation: guard check on `email_verified_at` removed | caught (1 failure) |
| Rehearsal on a replica of migrations 1–6 (live-like), single apply | Splinter: ERROR 0, WARN 3 definer RPCs + 7 `auth_rls_initplan` |
| Rehearsal: second apply | catalog unchanged (fingerprint identical) |
| Rehearsal: rollback script | catalog identical to the pre-migration fingerprint |
| Rehearsal: injected failure before commit | nothing applied (column, directory and view unchanged) |

**Hosted Supabase: not tested by the assistant.** It has no connection to the hosted project. The hosted state is the owner's report, and the owner's advisor check (1 ERROR, 5 WARN before the change).

## Production rollout

The runbook (pre-flight, backup, apply, post-apply checks, smoke tests, rollback) is in
`docs/SUPABASE_DEPLOYMENT.md`, section 2. The rollback script is `docs/sql/rollback-20261218100600.sql`. It is
not in `supabase/migrations`, so it cannot run automatically.

Migration 7 is idempotent (a second run changes nothing; tested) and is wrapped in one transaction. It should still
be applied **once**.

## Definer review (state after migration 7, local replica)

| Function | SECURITY | search_path | auth.uid() check | EXECUTE | Why |
|---|---|---|---|---|---|
| `set_my_free_fire_uid(text)` | DEFINER | `''` | yes (`NOT_AUTHENTICATED`) | authenticated | Only write path for the UID |
| `request_free_fire_uid_change(text,text)` | DEFINER | `''` | yes | authenticated | Only write path for UID requests |
| `complete_my_onboarding(text,date,text,text,boolean)` | DEFINER | `''` | yes | authenticated | Only write path for onboarding |
| `apply_onboarding(uuid,text,date,text,text,boolean)` | DEFINER | `''` | no (takes explicit user id; called by the two functions above and the signup trigger) | service_role only* | Internal |
| `handle_new_user()` | DEFINER | `''` | n/a (trigger) | service_role only* | Signup trigger |
| `profiles_fill_email_verified()` | DEFINER | `''` | n/a (trigger) | none (revoked, including service_role) | Trigger |
| `sync_profile_email_verified()` | DEFINER | `''` | n/a (trigger) | none (revoked, including service_role) | Trigger |
| `sync_player_directory()` | DEFINER | `''` | n/a (trigger) | none (revoked, including service_role) | Trigger |
| `is_admin()` | INVOKER | `''` | reads own row | authenticated | No definer needed |
| `current_player_is_verified()` | INVOKER | `''` | reads own row | authenticated | No definer needed |

\* `service_role` receives EXECUTE through Supabase's default privileges for new functions. The client roles do not. `service_role` is the server-only key. Keeping it on these internal functions is a residual, documented choice, not a client exposure.

## Residual items (not changed by migration 7)

- `auth_rls_initplan` (7, PERFORMANCE): policies call `auth.uid()` directly rather than `(select auth.uid())`. Not a security issue; fix in a later migration.
- Hosted Security Advisor counts reported by the owner before migration 7: 1 ERROR, 5 WARN.
- The hosted project was not queried by the assistant. Every hosted statement is owner-reported.
