# M5 roles, organiser ownership and revenue attribution (Phase 3)

Status: local candidate. Not applied to production. Staging status is in the M5 final report.

## 1. Roles

| Role | Stored in | Created by | Can |
|---|---|---|---|
| Player | `profiles.role = 'player'` (default) | Public sign-up | Browse, register, see own profile, registrations and account |
| Organiser | `profiles.role = 'organiser'` **and** an active row in `public.organisers` | Master Admin only (`admin_create_organiser`) | Manage own tournaments and their registrations |
| Master Admin | `profiles.role = 'admin'` (at most one row) | Database owner only (`designate_master_admin`, see the runbook) | Full platform administration; also an organiser identity |

Rules enforced in the database, not only in the app:

- A client cannot write `profiles.role` (column grants, and the role-change guard refuses any change without the
  designation/approval function's flag).
- Only one `admin` row can exist (`profiles_single_master_admin_key`, a unique partial index).
- Email verification is a precondition for becoming organiser or Master Admin. It never grants a role.
- An organiser's access is revoked by setting the organiser row to `suspended` or `removed`. The database checks the
  organiser row on every organiser action (`current_organiser_id()` returns null unless the row is active and the
  profile is active).
- The Master Admin cannot be removed as an organiser (`MASTER_ADMIN_IDENTITY`). They can be suspended.

## 2. Ownership

- `tournaments.organiser_id` links each tournament to an organiser identity.
- New tournaments must have an active owner. The trigger `tournaments_guard_owner` enforces this for every role.
- Organisers can insert and update only tournaments whose `organiser_id` is their own (RLS, plus the trigger). They can
  read their own tournaments, and public tournaments under the existing public-read rule. That rule is
  `tournaments_public_read`: `status <> 'draft'`. It does not check `is_demo` or the owner's status.
- The Master Admin can administer every tournament.
- Public visibility is unchanged: non-draft tournaments are public under the Milestone 2–5 rule.
- A non-admin cannot change `organiser_id` on an existing row (`TOURNAMENT_OWNER_LOCKED`).

## 3. Legacy tournaments (created before owners existed)

Migration `20261221130100` adds `organiser_id` as nullable with **no default and no backfill**. Guessing an owner is
unsafe. Existing rows keep `organiser_id = NULL`.

Behaviour for a legacy tournament:

- Public visibility: unchanged.
- Organisers: cannot edit or claim it.
- Master Admin: can see and edit it.

### Assignment process

1. **List.** On `/admin/organisers`, the section "Tournaments without an owner" lists every unowned tournament.
2. **Inspect.** Open the tournament's details (link in the list). Check the title, slug, status, format, dates and
   entry fee type, and confirm with the organiser which tournament they run.
3. **Choose.** Pick the active organiser from the list. Suspended or removed organisers are not offered.
4. **Confirm.** Tick the confirmation box. The form cannot submit without it.
5. **Assign.** The action calls `admin_assign_tournament_owner(tournament_id, organiser_id)`. The database:
   - requires the caller to be the active Master Admin;
   - refuses an already-owned tournament (`TOURNAMENT_ALREADY_OWNED`), so ownership is never silently reassigned;
   - refuses a missing organiser (`ORGANISER_NOT_FOUND`) or one that is not active (`ORGANISER_NOT_ACTIVE`);
   - changes **only** `organiser_id`. Registrations, squads, entry fees, results, status, dates and the other
     tournament fields are not touched;
   - writes `tournament.owner_assigned` to the audit log with the actor (the Master Admin), the organiser id and
     `source = legacy_assignment`. The generic tournament audit row is also written.

Do not assign production legacy tournaments in bulk. Produce the reviewable list first (the query in section 6),
verify each decision with the organiser, and assign one at a time.

## 4. Revenue attribution (neutral data only)

Table `public.revenue_attributions`. No payments, UPI, QR upload, payment approval, payouts, collections or transfers are
implemented. The table only records **which party an amount is attributed to**. It is not granted to `anon` or
`authenticated`, and no client writes to it.

| Source | Attributed to | Rule |
|---|---|---|
| Entry fee of a tournament owned by the Master Admin's organiser identity | The owner (Master Admin) | Owner's own tournaments belong to the owner |
| Entry fee of a tournament owned by another organiser | That organiser | Organiser's own revenue |
| Paid badges, profile customisation, premium platform items | TECH GAMER (`platform`) | Platform revenue |
| Sponsorship | TECH GAMER (`platform`) | Unless a separate agreement says otherwise (none exists yet) |
| Earned player credits | `player_credit` | Non-cash, kept separate from platform revenue |

Every row has `collection_route = 'pending_m9'`. The route is not decided. Check constraints enforce the ownership
shape for each source kind.

### Open business decision: M9

**Undecided.** Whether another organiser's entry fees are paid directly to the organiser, or collected by TECH GAMER
and passed on, is an open decision (M9). This project does not assume either model. It does not say that TECH GAMER
collects payments, and it does not say that organisers receive payments directly. Until M9 decides, no collection
route can be recorded.

## 5. Routing and access summary

- Login and the OAuth callback route each role to its home: player to `/dashboard`, organiser to `/organiser`, Master
  Admin to `/admin`. The role is read from the database on the server for that request.
- Every `/organiser` and `/admin` page checks the role, the account status and (for organisers) the active organiser
  identity on the server. The database checks again on every write and RPC.
- A removed or suspended organiser is denied the organiser area.

## 6. Reviewable list of legacy tournaments (read-only query for staging and production review)

```sql
select t.id, t.title, t.slug, t.status, t.format, t.entry_fee_type, t.starts_at,
       (select count(*) from public.registrations r where r.tournament_id = t.id) as registrations
  from public.tournaments t
 where t.organiser_id is null
 order by t.created_at;
```

## 7. Known limitations

- **Removed organisers keep their tournaments, and those tournaments still accept registrations.** Verified in the
  database: `admin_remove_organiser` revokes the organiser's access but does not change the tournament's status. The
  public-read policy checks only `status <> 'draft'`. The registration RPCs check only the tournament's status
  (`upcoming`) and deadline, not the owner's status. So an upcoming tournament of a removed organiser remains public
  and can still take entries until someone changes it. This is an open product decision. See section 9.
- **No reassignment path.** Once owned, a tournament cannot be reassigned by the app. This is deliberate for Phase 3.
- **No demotion path.** The Master Admin cannot be demoted from the app. See the runbook, section 8.
- **Migration history names differ on staging** from the repository filenames (section 8). A supported repair is required.

## 8. Staging state and migration history (M5 hardening pass)

Staging project: `tech-gamer-staging` (ref `emmtcryfxdoqrtdksmwy`). Production was not accessed.

All repository migrations `supabase/migrations/*.sql` (29 files) were replayed in order on a scratch database. Staging
catalogue fingerprints (functions with definitions, triggers, policies, constraints, indexes, RLS flags, column shape)
were then compared with that replay. They match exactly: 352 rows, identical aggregate hash. The fingerprint was taken
after `20261221130200` was applied.

Function-level check for `20261221130200`: the four role functions on staging have the same definition hash as the
repository file (after whitespace normalisation), are `SECURITY DEFINER`, owned by `postgres`, with `search_path=""`.
`admin_audit_logs.actor_id` is nullable and `admin_audit_logs_actor_required` exists, as the file defines.

Privileges (`has_function_privilege` / `has_table_privilege`) match the local replay for every M5 object. Note the
current state, which is what the repository produces:

- `designate_master_admin`: no EXECUTE for `public`, `anon`, `authenticated` or `service_role`.
- `admin_create_organiser`, `admin_set_organiser_status`, `admin_remove_organiser`, `admin_assign_tournament_owner`,
  `list_organiser_registrations`: EXECUTE for `authenticated` and `service_role`; not `anon` or `public`. The function
  body rejects any caller without `auth.uid()` and `is_admin()`, so `service_role` gets `ADMIN_REQUIRED`. Removing
  `service_role` EXECUTE is a tightening that needs a corrective migration. It is not made here.
- Trigger functions (`audit_admin_tournament_change`, `guard_profile_role_change`, `guard_organiser_profile`,
  `guard_tournament_owner`): no EXECUTE for `anon`, `authenticated` or `public`. `service_role` still has EXECUTE.
  This is hardening work to schedule, not a change made in this pass.

Migration history mapping. Supabase assigned its own version numbers to three operations, so the recorded versions do
not equal the repository filenames. The definitions are verified, so no corrective migration was needed.

| Repository file | Name on staging | Staging version |
|---|---|---|
| `20261221121200_milestone_5_audit_trigger_function_grants.sql` | `m5_audit_trigger_function_grants` | `20261221171231` |
| `20261221130000_m5_roles_and_organisers.sql` | `m5_roles_and_organisers` | `20261221171249` |
| `20261221130100_m5_tournament_ownership.sql` | `m5_tournament_ownership` | `20261221171312` |
| `20261221130200_m5_role_management_functions.sql` | `m5_role_management_functions` | `20261221171952` |

Reconciling these names requires a supported Supabase migration repair, which needs database credentials that this
environment does not have. Until that is done, the history names differ from the repository names. Nothing in the
history was edited by hand.

Manual operation for the project owner (history only; it runs no SQL, so the schema is not changed). Run it from a
machine with the Supabase CLI, linked to the staging project. Do not put the database password in a chat or a commit.
First confirm the current state with `supabase migration list --linked`, then:

```bash
# 1. Mark the generated-version rows as reverted (they are removed from history, not from the database).
supabase migration repair --status reverted 20261221171231 20261221171249 20261221171312 20261221171952 --linked

# 2. Record the repository versions as applied (their SQL is already in the database; the fingerprint above matches).
supabase migration repair --status applied 20261221121200 20261221130000 20261221130100 20261221130200 --linked

# 3. Confirm: the history should list the 29 repository versions and no generated versions.
supabase migration list --linked
```

Check the CLI version's `migration repair` behaviour first, because the exact handling of rows that have no local file
should be confirmed on that version. If the owner cannot run it, leave the history as it is. Do not edit
`supabase_migrations.schema_migrations` by hand.

Behaviour verified on staging in one transaction, rolled back by design, with throwaway identities. No data remained
afterwards (checked: zero auth users, profiles, organisers, tournaments or audit rows). Results: 29 checks passed and
0 failed, covering designation and single Master Admin, role self-elevation refused, designation refused to
`authenticated` and `service_role`, organiser creation and status restricted to the Master Admin, organiser tournament
scope, legacy assignment with the `tournament.owner_assigned` audit row, refusal to overwrite ownership, refusal of
suspended or unknown organisers, suspension blocking writes, the Master Admin identity not removable, removal keeping
tournament rows, removed organiser rows not deletable, no client write path to `revenue_attributions`, and audit NULL
actor limited to the database-owner designation.

Legal documents: `legal_document_versions` still holds its 2 rows (`terms` and `privacy`, `draft-2026-12`, status
`draft`, not current, unpublished). They were not modified.

Staging still has no Master Admin account and no real organisers (checked: zero profiles with role `admin`, zero
organisers, zero tournaments, zero auth users). Staging Auth settings are not changed by this work. Their state and the
manual steps are in section 10.

## 9. Organiser removal: consequences and recommendation (decision required, not implemented)

`admin_remove_organiser` is implemented and tested. It does the following, verified in the migration and the database
checks:

- sets the organiser row to `removed`;
- lowers the profile's role to `player`, under the guarded role flag;
- keeps every tournament, squad, registration, entry and result row;
- keeps the tournament's `organiser_id` pointing at the removed organiser (so the record of ownership survives);
- writes an `organiser.removed` audit row;
- refuses the Master Admin's own organiser identity (`MASTER_ADMIN_IDENTITY`).

Consequences that remain after removal:

| Area | Current behaviour | Risk |
|---|---|---|
| Access to the organiser area | Denied at once (the role is `player`, and `current_organiser_id()` returns null). | None. |
| Upcoming tournaments | Still public (`status <> 'draft'`). Still accept registrations (the RPCs check only the status and deadline). | Players can enter a tournament whose owner no longer manages it. |
| Draft tournaments | Hidden from the public. Still visible to the Master Admin. Nobody else can edit them. | Drafts are orphaned: no one can finish them except the Master Admin. |
| Live or completed tournaments | Still visible. Results entered earlier are kept. | Low. Historical data is not changed. |
| Reassignment | Not possible in the app. `admin_assign_tournament_owner` only assigns an owner to an unowned tournament. | Removed organisers' tournaments stay owned by a removed identity. |
| Re-adding the same player | `admin_create_organiser` reactivates the same organiser row (ON CONFLICT). The new status is `active`, and display name is replaced. | Reinstatement is by a new approval, so the audit trail shows the new approval. |

**Recommendation (for the product owner to decide; nothing here is built):**

1. Before a removal, the Master Admin must choose one of these for each of the organiser's non-finished tournaments:
   (a) reassign it to another active organiser (needs a new, audited reassignment function, which does not exist);
   (b) move it to `draft` (hidden), or (c) close registrations (`status` other than `upcoming`).
   The database should refuse the removal while any upcoming tournament is still owned by that organiser. This is a
   stronger rule than the current one, and it changes the removal behaviour, so it needs an explicit decision.
2. Until that decision is made, the Master Admin should **suspend** an organiser rather than remove them when tournaments
   are still running. Suspension is reversible and blocks the organiser's writes. It does not stop public registration
   either, so the Master Admin must still change the affected tournaments.
3. Reassignment and demotion were deliberately not built in this task.

Pending decisions for the owner: whether removal should be blocked while upcoming tournaments exist; whether registrations
should close automatically when an owner is removed or suspended; whether reassignment should be a supported
function with its own audit event.

## 10. Auth readiness (staging, read-only check; no settings changed)

Read from `tech-gamer-staging` (ref `emmtcryfxdoqrtdksmwy`) with the Supabase auth configuration endpoint:

| Setting | Staging value | Needed for |
|---|---|---|
| Site URL | `http://localhost:3000` | Local development only. Staging needs its own origin (see below). |
| Redirect allowlist | empty | Every flow fails to redirect back to the site until it lists the callback. |
| Email provider | enabled | Sign-up confirmation, password reset, email change. |
| Auto-confirm | off | Correct: sign-up must verify email before any role can be granted. |
| SMTP | not set (built-in sender) | Real email delivery. The built-in sender is rate limited (2 emails per hour here) and not for production. |
| Google provider | disabled, no client ID or secret | "Continue with Google" shows "Google sign-in is not enabled for this project yet." (`src/lib/auth/messages.ts`). |
| Sign-ups | enabled | Player sign-up. |
| JWT expiry | 3600 s | Session length. |
| Password minimum | 6 characters | Weak for production; a product decision. |
| Refresh token rotation | on | Expected. |
| Unverified email sign-in | not allowed | Expected. |

What the app needs (from the code, verified by reading it):

- Callback URL: `{SITE_URL}/auth/callback?next=…`. The `next` value is a query string, so the redirect allowlist must
  match URLs with a query. Add `{origin}/auth/callback` and, if the dashboard needs it, `{origin}/auth/callback?next=**`.
  This matching was **not tested** from this environment.
- `SITE_URL` must be the public origin of the environment. In production the code requires `https` and refuses
  `tech-gamer.vercel.app`. In development it accepts `http` only for `localhost`, `127.0.0.1` or `[::1]`.
- Google sign-in (staging): in Google Cloud, create a Web OAuth client. Its authorised redirect URI is the Supabase
  callback for this project, `https://emmtcryfxdoqrtdksmwy.supabase.co/auth/v1/callback` (the standard Supabase pattern;
  confirm it in the Supabase dashboard). Enter the client ID and secret in the Supabase dashboard only.
  **No Google client was created and no secret was requested or stored for this task.**

Status of each flow:

| Flow | Verified here | Not verified (needs manual steps above) |
|---|---|---|
| Local development (`localhost:3000`) | Origin rules, callback route, role routing (unit tests and Playwright with mocked Auth) | Real sign-up against the live Auth service |
| Staging sign-up and email verification | Settings read (above) | Email delivery: SMTP is unset and the built-in sender's limit is 2 per hour. Not tested. |
| Password reset | Code path exists, origin rule checked in unit tests | Real email link. Not tested. |
| Google OAuth callback | Code path exists. Button shows the "not enabled" message while disabled. | Real OAuth round trip. Not possible until the provider is configured by the owner. |

Manual steps for the owner (dashboard only, staging first):

1. Set the staging Site URL to the staging origin, and add the callback URL(s) to the redirect allowlist.
2. Configure a custom SMTP provider for staging. Then send one sign-up and one password reset to a test inbox.
3. If Google sign-in is wanted on staging, create the OAuth client as above and enable the provider.
4. Do the same for production only after separate approval. Production was not accessed.
