# Master Admin designation runbook (Milestone 5, Phase 3)

This runbook describes how the single Master Admin (platform owner) is created. It matches the Phase 3 migrations
`20261221130000`, `20261221130100` and `20261221130200` and the function `public.designate_master_admin`.

**Scope and status.** This document describes the process. It does not create any account. No Master Admin exists
in production. Production designation is a separate, explicitly approved step, and must not be run from this
repository, from a script, from the app, or from chat.

**Never put in this document, in a chat, a ticket, a commit, or a log:** passwords, the database password, service-role
or secret keys, OAuth client secrets, or the owner's personal account details. Use the Supabase dashboard and the
SQL editor directly, in your own browser session.

---

## 0. Identify the project before doing anything

Every step below names a Supabase project. Check the project before each step.

| Environment | Project name | Project ref | Region | Use |
|---|---|---|---|---|
| Staging | `tech-gamer-staging` | `emmtcryfxdoqrtdksmwy` | `ap-south-1` (Mumbai) | Rehearsal and validation |
| Production | `tech-gamer` | `zmoahefcqjbfjtjlhggc` | `eu-central-1` | Live site. Only after explicit approval |

Checks, in the Supabase dashboard:

1. Open the project switcher. Confirm the project name and ref in the URL (`/project/<ref>`) match the table above.
2. Confirm the Site URL and redirect settings belong to the environment you intend to use.

**Stop if the name, ref or region does not match the environment you meant.** Do not continue in a project you cannot
positively identify.

Staging and production must be treated as separate. Never copy an identity, a password or a key from one to the other.
A staging rehearsal proves the process only. It does not designate the production owner.

---

## 1. Prerequisites

- The Phase 3 migrations are applied to the target project (see section 2 of the M5 final report). Check with:
  ```sql
  select to_regprocedure('public.designate_master_admin(uuid,text)') is not null as designation_fn_present,
         exists (select 1 from pg_indexes where indexname = 'profiles_single_master_admin_key') as single_admin_index_present;
  ```
  Both must be `true`. If either is `false`, stop: the migrations are not applied.
- You have dashboard access to the project as an owner. You can open the SQL editor.
- You have chosen a personal email address for the owner account. This document does not choose it.

## 2. Create the owner's Auth identity privately

1. In the Supabase dashboard: **Authentication → Users → Add user** (or the equivalent invite flow).
2. Enter the owner's email. Choose the password **yourself**, in the dashboard, and store it in your own password
   manager. Do not write it in this repository, in a note, or in chat.
3. Do not add the owner to any metadata that grants a role. Roles are stored only in `public.profiles.role`, and
   only the designation function can set `admin`. Metadata is not read for roles.

## 3. Create the owner's player profile and verify the email

1. Sign in once through the site (or the sign-in flow in staging), so that the profile row is created by the normal
   path and the account is onboarded (name, date of birth, Terms and Privacy acceptance). The designation function
   checks the role, the account status and the verified email, but **not** onboarding. Complete onboarding first
   anyway: the admin area sends accounts that have not finished onboarding to the onboarding page.
2. Verify the email. Either click the confirmation link, or in the dashboard open the user and use **Confirm email**.
   The function refuses unverified accounts (`PROFILE_NOT_VERIFIED`). Email verification **does not** grant admin
   rights. It is only a precondition.
3. Find the profile id (not the email) in the SQL editor:
   ```sql
   select p.id, p.public_id, p.role, p.account_status, p.onboarding_completed_at is not null as onboarded,
          (u.email_confirmed_at is not null) as email_verified
     from public.profiles p
     join auth.users u on u.id = p.id
    where u.email = '<OWNER_EMAIL>';   -- replace with the owner's email in the editor only; do not save it
   ```
   Expected: `role = player`, `account_status = active`, `onboarded = true`, `email_verified = true`.

## 4. Designate the Master Admin (owner-only)

Run this **once**, in the SQL editor, as the database owner (the `postgres` role the dashboard uses). It is the only
supported path.

```sql
select public.designate_master_admin('<PROFILE_ID_FROM_STEP_3>'::uuid, 'Optional organiser display name');
```

What it does, in one statement (it either completes fully or changes nothing):

1. Refuses if a Master Admin already exists (`MASTER_ADMIN_EXISTS`).
2. Locks the profile row and checks: role is `player`, status is `active`, email is verified.
3. Sets `profiles.role = 'admin'` under the guarded transaction flag.
4. Creates or reactivates the Master Admin's **organiser identity** (`public.organisers`). The Master Admin can
   organise tournaments through it.
5. Writes one audit row (section 6).
6. Returns the organiser id.

`EXECUTE` is revoked from `public`, `anon`, `authenticated` **and** `service_role`. A signed-in user, the app, and
the service key cannot call it. Only the database owner session can.

## 5. Verify the result

Run each query. All must return the expected value. Record the outputs in your change record, without secrets.

```sql
-- 5a. Profile role
select id, role, account_status from public.profiles where role = 'admin';
-- Expected: exactly one row, role = admin, account_status = active, id = the designated profile.

-- 5b. Organiser identity
select o.id, o.status, o.display_name, o.profile_id from public.organisers o
 where o.profile_id = '<PROFILE_ID>';
-- Expected: one row, status = active.

-- 5c. Single Master Admin
select count(*) as master_admins from public.profiles where role = 'admin';
-- Expected: 1.

-- 5d. Unique index in force
select indexdef from pg_indexes where indexname = 'profiles_single_master_admin_key';
-- Expected: CREATE UNIQUE INDEX ... ON public.profiles USING btree (role) WHERE (role = 'admin')
```

Then sign in as the owner through the site. **Expected:** the owner lands on `/admin`, and the Organisers page loads.

## 6. Verify the audit event

```sql
select action, target_type, target_id, actor_id, details, created_at
  from public.admin_audit_logs
 where action = 'master_admin.designated'
 order by created_at desc;
```

**Expected:**

- `actor_id` is **NULL**. The designation ran in an owner session with no authenticated user. The row does not invent
  an actor.
- `target_type = 'profile'` and `target_id` equals the designated profile id.
- `details` contains `"actor_kind": "database_owner"`, `"source": "owner_designation"`, `"target_profile_id"`, the
  organiser id, and the database session and current user names. `auth_uid_present` is `false`.

The database constraint `admin_audit_logs_actor_required` allows a NULL actor **only** for this action with
`actor_kind = 'database_owner'`. Every other audit event needs a real actor. The Audit page shows the NULL actor as
"Database owner (SQL, no user session)".

## 7. Confirm no second Master Admin can be created

The database enforces this in two ways: the function refuses (`MASTER_ADMIN_EXISTS`), and the unique index refuses
concurrent duplicates. Do **not** test this in production. In **staging only**, you may repeat section 4 with a
second test profile and expect `MASTER_ADMIN_EXISTS`. Then delete that test profile in staging.

Any other route is also refused:

- A client updating `profiles.role` directly: refused (`permission denied`, and the role guard).
- An organiser or player promoting themselves: refused. No client role can be written, and the Master Admin cannot be
  created from the app.
- The Master Admin creating an organiser of the Master Admin's own account: refused (`SELF_ORGANISER_NOT_ALLOWED`).

## 8. Recovery

| Symptom | Meaning | What to do |
|---|---|---|
| `PROFILE_NOT_FOUND` | No profile for that id | Re-run the lookup in step 3. Check you used the profile id, not the email. |
| `PROFILE_NOT_ELIGIBLE` | Role is already `organiser` or `admin` | If it is already the owner, step 5 passes. Otherwise stop and investigate who holds the role. |
| `PROFILE_NOT_ACTIVE` | Account is suspended | Restore the account status through the normal account process first. |
| `PROFILE_NOT_VERIFIED` | Email not confirmed | Confirm the email (step 3), then retry. |
| `MASTER_ADMIN_EXISTS` | A Master Admin already exists | Run step 5a. If it is the owner, you are done. If it is someone else, **stop**. Do not force a second admin. |

The designation is a single statement, so a failed attempt changes nothing. There is no partial state to repair.

**If the wrong profile was designated.** No supported demotion function exists in Phase 3. Recovery requires a manual
owner-session change, which is a separate decision. Stop, record the incident outside the database, and escalate
before changing anything. This is an open item (M5 final report, section 13).

## 9. Staging versus production

- **Staging (`tech-gamer-staging`, `emmtcryfxdoqrtdksmwy`)** may be used to rehearse sections 1–7 with test identities,
  clearly labelled, and deleted afterwards. The rehearsal designates a staging test identity only.
- **Production (`tech-gamer`, `zmoahefcqjbfjtjlhggc`)**: do not run this process until the owner has approved the
  production rollout in writing, the migrations have been reviewed on production, and the owner is ready to perform
  section 2 privately. The production designation is then performed by the owner, in the production SQL editor, in a
  single session, using the owner's own identity.
- Never copy staging test accounts, passwords or keys to production.
- Never use a production credential against staging, or a staging credential against production.

## 10. After designation

- Turn on the owner's own multi-factor authentication in the dashboard, if your plan allows it.
- Keep the owner's password in a password manager. Do not share it.
- Record the designation date, the verification outputs (step 5) and the audit row id (step 6) in the change record.
