# Supabase deployment plan (hosted project)

Status: **plan for review. Not applied.** Nothing in this document has been run against the hosted project.

- Project reference: `zmoahefcqjbfjtjlhggc`
- Project URL: `https://zmoahefcqjbfjtjlhggc.supabase.co` (public address, not a secret)
- Last known state (owner-reported): active project, no application tables in `public`, no application migrations recorded.

Never put the database password, the service-role key or any token in this repository, in logs or in screenshots.
The web app needs only the URL and the publishable (anon) key. The service-role key must never be given to the web app.

---

## 1. Read-only pre-flight checks

Run these in the Supabase SQL Editor before anything else. They only read.

```sql
-- Application tables already present? (expected: none)
select table_name from information_schema.tables where table_schema = 'public' order by 1;

-- Migrations already recorded? (schema may not exist; expected: none for this project)
select to_regclass('supabase_migrations.schema_migrations') as migrations_table;

-- Event triggers (the rls_auto_enable() finding) and the function's definition and privileges
select evtname, evtevent, evtenabled, evtfoid::regproc as function
  from pg_event_trigger order by evtname;

select p.oid::regprocedure as fn, p.prosecdef as security_definer,
       pg_get_userbyid(p.proowner) as owner, p.proacl
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'rls_auto_enable';

-- Existing auth trigger names (expected: none from this project)
select tgname from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal;
```

**Interpreting `rls_auto_enable()`:**
- If the function does **not** exist, migration `20261218100500` does nothing.
- If it exists and an event trigger runs it, migration `20261218100500` removes EXECUTE from `public`, `anon` and `authenticated`. It does **not** drop or disable the event trigger. Local testing (`tests/db/rls-auto-enable.test.ts`) confirmed that the trigger still enables RLS on new tables after the revoke.
- Do not drop the event trigger or edit the function body without first reviewing its source (the `pg_get_functiondef` output) and agreeing the change.

## 2. Apply the migrations (after owner approval)

Apply in filename order, each file exactly once.

| # | File | Purpose |
|---|------|---------|
| 1 | `20261218100000_core_schema.sql` | Tables, constraints, indexes |
| 2 | `20261218100100_functions_and_triggers.sql` | Functions, signup trigger on `auth.users`, guards |
| 3 | `20261218100200_rls_and_grants.sql` | RLS, grants, public view |
| 4 | `20261218100300_legal_draft_versions.sql` | DRAFT placeholders, **not current** |
| 5 | `20261218100400_publish_gated_legal_versions.sql` | **Correction:** only published versions can be current or accepted; published text is immutable |
| 6 | `20261218100500_harden_rls_auto_enable.sql` | Removes client EXECUTE from `rls_auto_enable()` if it exists |
| 7 | `20261218100600_security_advisor_remediation.sql` | Security advisor fixes: public view becomes SECURITY INVOKER over a narrow `player_directory` table; helpers become SECURITY INVOKER; verification mirror on `profiles`; explicit EXECUTE grants. See `docs/SECURITY_ADVISOR.md` |

Two ways to apply:
- **SQL Editor:** paste each file in order and run it. Stop at the first error and report it. Do not continue past a failure.
- **Supabase CLI:** `supabase link --project-ref zmoahefcqjbfjtjlhggc`, then `supabase db push`. This needs a `supabase/config.toml`, which the repository does not yet contain. Create it with `supabase init` in a separate branch first, and review the result.

Before applying, export the current schema (the pre-flight output) and record it, so the state before the change is on file.

## 3. Post-apply verification (read-only)

```sql
select document_type, version, status, is_current from public.legal_document_versions order by 1;
-- expected before publication: 2 rows, both status 'draft', both is_current = false

select count(*) from information_schema.tables where table_schema = 'public';
-- expected: 11 base tables (10 core + player_directory) plus 1 view (public_player_profiles); information_schema counts views too, so 12 rows

select relname, relrowsecurity from pg_class
 where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1;
-- expected: relrowsecurity = true for every table
```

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

- This document has not been run against the hosted project. Everything in sections 2–8 is a plan until the owner approves and applies it.
- Migrations are forward-only. Rolling back means a new migration, not an undo.
- Admin review of UID requests is Milestone 5 and is not part of this deployment.
