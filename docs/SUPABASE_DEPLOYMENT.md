# Supabase deployment plan (hosted project)

Status:
- **Migrations 1–6 are applied** to the hosted project. This is owner-reported. The sandbox cannot reach Supabase, so it was not verified from here.
- **Migration 7 (`20261221100925`) is pending** owner review and approval. It has been tested only against local PostgreSQL 16.2, not the hosted project.
- Do not re-run migrations 1–6.

- Project reference: `zmoahefcqjbfjtjlhggc`
- Project URL: `https://zmoahefcqjbfjtjlhggc.supabase.co` (public address, not a secret)
- Hosted state (owner-reported): migrations 1–6 applied. Migration 7 not applied.

Never put the database password, the service-role key or any token in this repository, in logs or in screenshots.
The web app needs only the URL and the publishable (anon) key. The service-role key must never be given to the web app.

---

## 1. Read-only pre-flight checks

Run these in the Supabase SQL Editor before migration 7. They only read. Record the output.

```sql
-- Migrations 1-6 present: 10 core tables plus the view. player_directory must NOT exist yet.
select table_name from information_schema.tables where table_schema = 'public' order by 1;

-- Migration 7 not yet applied: expected NO rows
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'profiles' and column_name = 'email_verified_at';

-- Public view is still the owner-rights version: expected reloptions = null
select relname, reloptions from pg_class where relname = 'public_player_profiles';

-- Auth triggers before migration 7: expected only on_auth_user_created
select tgname from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal;

-- Migrations recorded by the CLI, if any (the schema may not exist)
select to_regclass('supabase_migrations.schema_migrations') as migrations_table;

-- Event triggers (the rls_auto_enable() finding) and the function's definition and privileges
select evtname, evtevent, evtenabled, evtfoid::regproc as function
  from pg_event_trigger order by evtname;

select p.oid::regprocedure as fn, p.prosecdef as security_definer,
       pg_get_userbyid(p.proowner) as owner, p.proacl
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'rls_auto_enable';

```

**Interpreting `rls_auto_enable()`:**
- If the function does **not** exist, migration `20261221100906` does nothing.
- If it exists and an event trigger runs it, migration `20261221100906` removes EXECUTE from `public`, `anon` and `authenticated`. It does **not** drop or disable the event trigger. Local testing (`tests/db/rls-auto-enable.test.ts`) confirmed that the trigger still enables RLS on new tables after the revoke.
- Do not drop the event trigger or edit the function body without first reviewing its source (the `pg_get_functiondef` output) and agreeing the change.

### 2.0 Migration history (for reference)

| # | File | Status | Purpose |
|---|------|--------|---------|
| 1 | `20261221100750_core_schema.sql` | applied (owner-reported) | Tables, constraints, indexes |
| 2 | `20261221100823_functions_and_triggers.sql` | applied (owner-reported) | Functions, signup trigger on `auth.users`, guards |
| 3 | `20261221100838_rls_and_grants.sql` | applied (owner-reported) | RLS, grants, public view |
| 4 | `20261221100847_legal_draft_versions.sql` | applied (owner-reported) | DRAFT placeholders, **not current** |
| 5 | `20261221100858_publish_gated_legal_versions.sql` | applied (owner-reported) | Only published versions can be current or accepted; published text is immutable |
| 6 | `20261221100906_harden_rls_auto_enable.sql` | applied (owner-reported) | Removes client EXECUTE from `rls_auto_enable()` if it exists |
| 7 | `20261221100925_security_advisor_remediation.sql` | **pending** | Public view becomes SECURITY INVOKER over a narrow `player_directory` table; helpers become SECURITY INVOKER; verification mirror on `profiles`; explicit EXECUTE grants. See `docs/SECURITY_ADVISOR.md` |

## 2. Production runbook for migration 7 (`20261221100925`)

**Status of the hosted project (owner-reported, checked by the owner on the live project):**
- migrations 1–6 applied;
- migration 7 **not** applied; `profiles.email_verified_at` absent; `player_directory` absent;
- `public.public_player_profiles` is `security_invoker=false` and reads `profiles`;
- `is_admin`, `current_player_is_verified` and the three RPCs are SECURITY DEFINER as the repo describes;
- Security Advisor: 1 ERROR, 5 WARN.

The assistant that prepared this runbook **did not query the hosted project** and did not change it. Every hosted statement above is the owner's.

**Reviewed file (exact bytes to apply):**
```
b3470ad6eeecc4038de69f14d158c53154e74d15cb5261893af515b494e09291  supabase/migrations/20261221100925_security_advisor_remediation.sql
b459f230c409257e384e68a31c52f76a9bda082a7334fcbd6de408c733d57e10  docs/sql/rollback-20261221100925.sql
```
Confirm with `sha256sum` on the file you will paste. If the hash differs, stop: the file is not the reviewed version.

**Hash status (Round 25, not yet re-approved by the owner).** Both files were renamed, and their version-number comments were updated, so the reviewed hashes above no longer match the repo:
- Migration: the committed file hashes to `d1ff741748e02fc91476c92fa851c3a6911ac914342b816c07661ead5d87a36d`. The `b3470ad6…` hash above is the owner's reviewed copy, outside the repo. The two differ only in comment lines (`100200` column-grant wording). Executable SQL is identical. Which copy is the reviewed one needs owner confirmation.
- Rollback: the hash changed (`862b8c38…` → `b459f230…`) because one header comment now names the new version. Its SQL is unchanged. The owner must re-approve the new hash before this rollback is used.

### 2.1 Preconditions
- Repository at commit `2303b3c` or later on `arena/2327ea08-tech-gaming`, with the file hashes above.
- A backup taken by the owner, in the owner's own session, just before the change. Use the Supabase dashboard backup or a point-in-time restore point, or run `pg_dump` with the owner's own credentials. Record the time. The assistant does not take or hold backups.
- Someone available to run the smoke tests in section 2.6.
- Expected effect on locks: brief `ACCESS EXCLUSIVE` locks on `public.profiles` (adding a column and creating triggers) and on the view. Expect seconds on a small table. Run in a quiet period.

### 2.2 Pre-flight (read-only; record every output)
Run the section 1 queries, then these as well:
```sql
-- Migration 7 must not be present yet. Expected: 0 rows.
select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'email_verified_at';
select to_regclass('public.player_directory');                       -- expected: null

-- The migration role must be able to read auth.users (the new fill trigger reads it). Expected: a number.
select count(*) from auth.users;

-- Row counts that the apply must not change (profiles), and the expected directory size (eligible profiles).
select count(*) as profiles from public.profiles;
select count(*) as eligible from public.profiles where account_status = 'active' and onboarding_completed_at is not null;

-- Definitions to keep for the rollback reference (copy the output into the change record).
select pg_get_functiondef('public.current_player_is_verified()'::regprocedure);
select pg_get_functiondef('public.is_admin()'::regprocedure);
select pg_get_viewdef('public.public_player_profiles'::regclass, true);
select evtname, evtenabled from pg_event_trigger order by evtname;
```
Stop if the migration 7 objects already exist, if `auth.users` cannot be read, or if the event-trigger list is different from what you expected.

### 2.3 Apply (once)
1. Open the file `supabase/migrations/20261221100925_security_advisor_remediation.sql` and check its hash.
2. Paste the **whole file** into the SQL Editor and run it once.
3. The file is one transaction (`begin` … `commit`). If any statement fails, the whole change is rolled back and the database is unchanged. Report the error. **Do not re-run the file without review.**

The file is written so that a second run changes nothing (this was tested locally). It is still meant to be applied **once**. Record it as applied in the change log, not in a migration table, since the project has no migration history.

### 2.4 Post-apply verification (read-only)
```sql
-- Migration 7 objects present
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'profiles' and column_name = 'email_verified_at';   -- 1 row
select to_regclass('public.player_directory') is not null as directory_exists;                    -- true

-- View is SECURITY INVOKER
select relname, reloptions from pg_class where relname = 'public_player_profiles';                 -- {security_invoker=true}

-- The four auth/profile triggers exist, and on_auth_user_created is still there
select c.relname as table_name, t.tgname from pg_trigger t join pg_class c on c.oid = t.tgrelid
 where not t.tgisinternal
   and t.tgname in ('on_auth_user_created','sync_profile_email_verified','profiles_fill_email_verified','profiles_sync_player_directory')
 order by 2;                                                                                        -- 4 rows

-- Event triggers unchanged from the pre-flight output
select evtname, evtenabled from pg_event_trigger order by evtname;                                  -- identical to pre-flight

-- SECURITY DEFINER functions: client EXECUTE only for the three RPCs; no anon; no service_role on triggers
select p.oid::regprocedure as fn, p.prosecdef,
       has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_exec,
       has_function_privilege('service_role', p.oid, 'execute') as service_exec
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prosecdef
 order by 1;
-- expected: anon_exec false everywhere; auth_exec true only for set_my_free_fire_uid, request_free_fire_uid_change,
-- complete_my_onboarding; the three *_email_verified / sync_player_directory functions: all false

-- Helpers are now SECURITY INVOKER
select proname, prosecdef from pg_proc where proname in ('is_admin','current_player_is_verified') order by 1;   -- both false

-- player_directory: only the three public columns, for anon and authenticated
select grantee, column_name from information_schema.column_privileges
 where table_schema = 'public' and table_name = 'player_directory' and privilege_type = 'SELECT'
   and grantee in ('anon', 'authenticated')
 order by 1, 2;                                                                                      -- 6 rows: 3 columns x 2 roles

-- Directory is exactly the active, onboarded profiles
select
  (select count(*) from public.player_directory d
    where not exists (select 1 from public.profiles p
                       where p.id = d.id and p.account_status = 'active' and p.onboarding_completed_at is not null)) as extra_rows,
  (select count(*) from public.profiles p
    where p.account_status = 'active' and p.onboarding_completed_at is not null
      and not exists (select 1 from public.player_directory d where d.id = p.id)) as missing_rows;     -- 0 and 0

-- Verification mirror matches auth.users
select count(*) as mismatched from public.profiles p join auth.users u on u.id = p.id
 where p.email_verified_at is distinct from u.email_confirmed_at;                                   -- 0

-- Profile count unchanged from pre-flight
select count(*) as profiles from public.profiles;                                                   -- same as 2.2

-- Legal state unchanged by migration 7 (the rows you saw before)
select document_type, version, status, is_current from public.legal_document_versions order by 1;

-- RLS on every public table
select relname, relrowsecurity from pg_class
 where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1;                         -- true for every table (11 base tables)
```
Then run the **Security Advisor** (Supabase dashboard → Advisors → Security). Expected: **0 ERROR**, and **3 WARN**: `complete_my_onboarding`, `request_free_fire_uid_change`, `set_my_free_fire_uid` (kept SECURITY DEFINER on purpose; see `docs/SECURITY_ADVISOR.md`). The 7 `auth_rls_initplan` items are performance lints and may still appear.

### 2.5 Decision point
- **All checks in 2.4 as expected and the smoke tests pass:** done. Record the change.
- **Any check in 2.4 unexpected:** stop and report. Do not apply further changes. Decide between investigation and rollback (2.7).

### 2.6 Smoke test (test accounts only, after the change)
1. Sign in as an existing verified player: the dashboard opens and their own profile shows.
2. Anonymous visit: the leaderboard / public player list loads and shows only active, onboarded players, with Player ID, name and IGN.
3. A player who is suspended, or who has not finished onboarding, does not appear on the public list.
4. Free Fire UID: a player with no UID can set it once; a second change creates a pending request and does not change the UID.
5. Sign-up with a new test email: the profile is created and the verification email link still works (the mirror is updated when the email is confirmed).

Email delivery and Google sign-in are not tested from this environment. Test them on the live project with test accounts before relying on them.

### 2.7 Rollback (only with owner approval)
Use this if the verification in 2.4 fails and cannot be fixed by a small follow-up, or if the smoke test in 2.6 shows that sign-in, onboarding, or the public list is broken.

1. Take a backup, or confirm the one from 2.1 is still good.
2. Run `docs/sql/rollback-20261221100925.sql` **once**, in the SQL Editor, as one script. It is a single transaction. Its file hash is in the table above.
3. Re-run the section 1 pre-flight queries and compare them with the recorded outputs. They should match the 2.2 state (no `player_directory`, no `email_verified_at`, `reloptions` null).

**Effect of the rollback:**
- The Security Advisor ERROR returns (`public_player_profiles` is owner-rights again), and the five WARN items return. This is the state before the remediation.
- `player_directory` and `profiles.email_verified_at` are removed. Neither holds source data: the directory is derived from `profiles`, and the mirror is a copy of `auth.users.email_confirmed_at`. Migration 7 can be applied again later to rebuild both.
- No `profiles`, `auth.users`, legal, or acceptance data is removed.
- Locally, the rollback was verified to restore the exact pre-migration catalog (functions, view, triggers, grants, RLS, policies), using a fingerprint comparison. That check ran on a local replica, not on the hosted project.

Rollback is the owner's decision. The assistant does not run it.

## 4. Publish the Terms and Privacy Policy (owner action, after legal review)

Sign-up and onboarding stay **paused** until both documents are published. The app reads the current published versions from the database and shows a "paused" state until then.

1. Get the final Terms and Privacy Policy text reviewed and approved. The placeholder pages in the app must be replaced with the same text.
2. Choose new version identifiers (lowercase, for example `terms-2027-01` and `privacy-2027-01`).
3. Publish, in one transaction, replacing the `<…>` placeholders:

```sql
begin;
update public.legal_document_versions set is_current = false
 where document_type in ('terms', 'privacy') and is_current;

insert into public.legal_document_versions (document_type, version, title, status, is_current, published_at)
values
  ('terms',   '<terms-version>',   '<Terms & Conditions title, as approved>',   'published', true, now()),
  ('privacy', '<privacy-version>', '<Privacy Policy title, as approved>',         'published', true, now());
commit;
```

Published rows are immutable (migration 5). To change the text later, publish a new version. Do not edit a published row.

Note: existing acceptances keep referring to the old version. This is intended, as the historical record.

## 5. Authentication settings (Supabase dashboard)

- **Authentication → URL configuration:** Site URL = the production origin (for example `https://<your-domain>`). Add redirect URLs for `https://<your-domain>/auth/callback` and, for local work, `http://localhost:3000/auth/callback`.
- **Email confirmations:** enabled (the app requires a verified email before dashboard access).
- **SMTP:** configure a custom SMTP provider before launch. The built-in sender is rate-limited and not for production. **Email delivery has not been tested from this environment.**
- **Email templates:** review the signup, recovery and magic-link templates. They must not promise anything about the product.

## 6. Google sign-in (optional, needs owner credentials)

1. In Google Cloud Console, create an OAuth client (type: Web application).
2. Authorized redirect URI: `https://zmoahefcqjbfjtjlhggc.supabase.co/auth/v1/callback`
3. In Supabase → Authentication → Providers → Google: enter the client ID and client secret **in the dashboard only**, and enable the provider.

Until this is done, the "Continue with Google" button returns a clear "not enabled" message. **Google sign-in has not been tested against the hosted project.**

## 7. Hosting environment variables

Set these in the hosting provider (for example Vercel → Project → Environment Variables). Values come from Supabase → Project Settings → API.

| Variable | Value | Secret? |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://zmoahefcqjbfjtjlhggc.supabase.co` | No (public) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the publishable/anon key | Public by design, but do not commit it |
| `SITE_URL` | `https://tech-gaming-three.vercel.app` (or the custom production domain) | No. **Required in production:** the app fails closed without a valid HTTPS origin and never falls back to a guessed host. |

Do **not** set the service-role key for the web app. Do not set `TEST_DATABASE_URL` in hosting.

## 8. Smoke test after deployment (use test accounts only)

1. Sign-up page shows the form (not the paused notice) once step 4 is done.
2. Sign-up with a test email, then the verification email arrives and the link opens the dashboard.
3. The profile shows a `TG-XXXXXX` Player ID that does not change after edits.
4. A second test account cannot read the first account's profile (`/rest/v1/profiles` returns no rows for another user).
5. Free Fire UID: first set succeeds; a change creates a pending request and does not change the UID.

## 9. Known limitations

- Migration 7 has not been run against the hosted project. The sandbox cannot reach Supabase. It has been verified only on a local PostgreSQL 16.2 that replays migrations 1–6 from this repository and then applies 7, including a data upgrade test (`tests/db/upgrade-migration-7.test.ts`). The hosted schema must match the repo's migrations 1–6. Check it with the section 1 pre-flight before applying 7.
- Sections 4–8 are still a plan until the owner approves and applies them.
- Migrations are forward-only. Rolling back means a new migration, not an undo.
- Admin review of UID requests is Milestone 5 and is not part of this deployment.
