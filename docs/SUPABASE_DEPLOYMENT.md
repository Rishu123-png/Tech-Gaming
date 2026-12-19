# Supabase deployment plan (hosted project)

Status:
- **Migrations 1–6 are applied** to the hosted project. This is owner-reported. The sandbox cannot reach Supabase, so it was not verified from here.
- **Migration 7 (`20261218100600`) is pending** owner review and approval. It has been tested only against local PostgreSQL 16.2, not the hosted project.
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
- If the function does **not** exist, migration `20261218100500` does nothing.
- If it exists and an event trigger runs it, migration `20261218100500` removes EXECUTE from `public`, `anon` and `authenticated`. It does **not** drop or disable the event trigger. Local testing (`tests/db/rls-auto-enable.test.ts`) confirmed that the trigger still enables RLS on new tables after the revoke.
- Do not drop the event trigger or edit the function body without first reviewing its source (the `pg_get_functiondef` output) and agreeing the change.

## 2. Apply migration 7 (after owner approval)

Migrations 1–6 are already applied. Apply **only** `20261218100600_security_advisor_remediation.sql`.

| # | File | Status | Purpose |
|---|------|--------|---------|
| 1 | `20261218100000_core_schema.sql` | applied (owner-reported) | Tables, constraints, indexes |
| 2 | `20261218100100_functions_and_triggers.sql` | applied (owner-reported) | Functions, signup trigger on `auth.users`, guards |
| 3 | `20261218100200_rls_and_grants.sql` | applied (owner-reported) | RLS, grants, public view |
| 4 | `20261218100300_legal_draft_versions.sql` | applied (owner-reported) | DRAFT placeholders, **not current** |
| 5 | `20261218100400_publish_gated_legal_versions.sql` | applied (owner-reported) | Only published versions can be current or accepted; published text is immutable |
| 6 | `20261218100500_harden_rls_auto_enable.sql` | applied (owner-reported) | Removes client EXECUTE from `rls_auto_enable()` if it exists |
| 7 | `20261218100600_security_advisor_remediation.sql` | **pending** | Public view becomes SECURITY INVOKER over a narrow `player_directory` table; helpers become SECURITY INVOKER; verification mirror on `profiles`; explicit EXECUTE grants. See `docs/SECURITY_ADVISOR.md` |

How to apply migration 7:
- **SQL Editor:** paste the whole file and run it once. If any statement fails, stop, report the error, and do not re-run the file without review.
- **Supabase CLI:** not used yet. The repository has no `supabase/config.toml`. Do not use `supabase db push` until the migration history is reconciled, because it could try to re-run 1–6.

What migration 7 adds to the hosted project:
- a new table `public.player_directory`, a new column `public.profiles.email_verified_at`;
- three new triggers: `profiles_fill_email_verified` (BEFORE INSERT on `profiles`), `sync_profile_email_verified` (AFTER INSERT OR UPDATE OF `email_confirmed_at` on `auth.users`), `profiles_sync_player_directory` (AFTER INSERT/UPDATE/DELETE on `profiles`);
- it recreates the view `public_player_profiles`;
- it changes three functions to SECURITY INVOKER and revokes EXECUTE on several others.

It does not disable or modify `on_auth_user_created`, any event trigger, or `rls_auto_enable()`.

Before applying: export the pre-flight output and record it, so the state before the change is on file.

## 3. Post-apply verification (read-only)

```sql
-- Migration 7 objects present
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'profiles' and column_name = 'email_verified_at';   -- 1 row
select to_regclass('public.player_directory') is not null as directory_exists;                   -- true

-- View is SECURITY INVOKER
select relname, reloptions from pg_class where relname = 'public_player_profiles';                -- {security_invoker=true}

-- The four auth/profile triggers exist
select c.relname as table_name, t.tgname from pg_trigger t join pg_class c on c.oid = t.tgrelid
 where not t.tgisinternal
   and t.tgname in ('on_auth_user_created','sync_profile_email_verified','profiles_fill_email_verified','profiles_sync_player_directory')
 order by 2;                                                                                       -- 4 rows

-- Event triggers unchanged from the pre-flight output
select evtname, evtenabled from pg_event_trigger order by evtname;                                 -- same as before

-- Definer functions: only the three client RPCs are client-executable
select p.oid::regprocedure as fn, p.prosecdef,
       has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_exec
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prosecdef
 order by 1;
-- expected: anon_exec false everywhere; auth_exec true only for set_my_free_fire_uid, request_free_fire_uid_change, complete_my_onboarding

-- player_directory column grants: only the three public columns, for anon and authenticated
select grantee, column_name from information_schema.column_privileges
 where table_schema = 'public' and table_name = 'player_directory' and privilege_type = 'SELECT'
   and grantee in ('anon', 'authenticated')
 order by 1, 2;
-- expected: anon and authenticated each have free_fire_ign, player_name, public_id only

-- Directory is exactly the active, onboarded profiles
select
  (select count(*) from public.player_directory d
    where not exists (select 1 from public.profiles p
                       where p.id = d.id and p.account_status = 'active' and p.onboarding_completed_at is not null)) as extra_rows,
  (select count(*) from public.profiles p
    where p.account_status = 'active' and p.onboarding_completed_at is not null
      and not exists (select 1 from public.player_directory d where d.id = p.id)) as missing_rows;
-- expected: 0 and 0

-- Verification mirror matches auth.users
select count(*) as mismatched from public.profiles p join auth.users u on u.id = p.id
 where p.email_verified_at is distinct from u.email_confirmed_at;                                  -- 0

-- Legal state: unchanged by migration 7
select document_type, version, status, is_current from public.legal_document_versions order by 1;
-- expected before publication: 2 rows, both status 'draft', both is_current = false

select count(*) from information_schema.tables where table_schema = 'public';
-- expected: 11 base tables (10 core + player_directory) plus 1 view = 12 rows

select relname, relrowsecurity from pg_class
 where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1;
-- expected: relrowsecurity = true for every table
```

Then run the advisor (Supabase dashboard → Advisors → Security). Expected: no ERROR, and only the three intentional WARN items for the client RPCs. The `auth_rls_initplan` performance warnings may remain.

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
| `SITE_URL` | `https://<your-domain>` | No |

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
