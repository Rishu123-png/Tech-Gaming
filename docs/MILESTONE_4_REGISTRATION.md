# Milestone 4: Registration, squads and invitations

Status: reconstructed on `b157f29` (Round 10). The original Round 8 files were not preserved. This document
describes the behaviour of the reconstruction and the Round 10 hardening. It is local-PostgreSQL verified only.
No hosted Supabase project has been changed.

Migrations: `20261218101000_milestone_4_registration.sql`, `20261218101100_registration_lifecycle.sql`.
Rollbacks: `supabase/rollbacks/R_D_20261218101000_*.sql`, `supabase/rollbacks/R_E_20261218101100_*.sql`.
Player-facing messages: `src/lib/registration/errors.ts`.

## Limits enforced in the database

| Limit | Value | Where | Error |
| --- | --- | --- | --- |
| Player ID lookups per account (successful and refused), per hour | 60 | `invite_to_squad` (durable, Round 21 limiter) | `PLAYER_LOOKUP_RATE_LIMITED` |
| Player ID lookups per account (successful and refused), per 24 hours | 200 | `invite_to_squad` (durable, Round 21 limiter) | `PLAYER_LOOKUP_RATE_LIMITED` |
| Invitations per leader, per hour | 10 | `invite_to_squad` | `INVITE_RATE_LIMITED` |
| Invitations per leader, per day | 30 | `invite_to_squad` | `INVITE_RATE_LIMITED` |
| Pending invitations per squad | 3 | `invite_to_squad` | `SQUAD_INVITATION_LIMIT` |
| Pending invitations per target player (all squads) | 3 | `invite_to_squad` | `PLAYER_UNAVAILABLE` (same as an unknown ID) |
| Invitation lifetime | 7 days from creation | invite, accept, list | `INVITATION_EXPIRED` on accept |
| Squad size | 4 (including the leader) | accept | `SQUAD_FULL` |
| Squad registration roster | exactly 4, all eligible | `register_squad` | `SQUAD_NOT_FULL`, `ROSTER_NOT_ELIGIBLE` |

Suspended leaders cannot invite (`ACCOUNT_NOT_ACTIVE`). Invitations from a suspended leader's squad cannot be accepted (`TEAM_UNAVAILABLE`). Suspended players cannot register (eligibility gate).

Concurrency: caps are checked after the relevant row locks are taken, using `clock_timestamp()`. The leader's
profile row serialises that leader's rate counters. The target's profile row serialises per-target caps across leaders.

## Player ID non-enumeration

For `invite_to_squad`, these outcomes all return `PLAYER_UNAVAILABLE`: a malformed ID, an unknown ID, the leader's
own ID, an ineligible player, an existing member, an existing pending invitation, and a target at the per-target cap.
Rate-limit and squad-cap errors depend only on the leader's own activity and the squad, not on the target.

**Lookup limiter (Round 21, migration `20261218101600_player_lookup_limiter.sql`).** Every Player ID lookup now goes
through `invite_to_squad`, which is a wrapper. It takes a per-account advisory lock, counts that account's attempts in
`player_lookup_attempts` (server time only), and then calls the internal `invite_to_squad_core`. The core's refusals are
caught inside a sub-block, so the attempt is logged outside it. The wrapper returns a status instead of raising, so
refused attempts are kept. Refused attempts count toward the limit. A call blocked by the limit is not logged, so an account
cannot extend its own block. The log stores the account, the outcome and a timestamp, never the target Player ID.
The limit is per account, not per IP. An attacker with many accounts can still probe at a higher total rate. Edge
rate limiting by IP is a separate, recommended layer. Clients cannot read, write or reset the log, and cannot call the core.
Rollback: `supabase/rollbacks/R_J_20261218101600_player_lookup_limiter.sql`. It discards the log, which is a rate window only.

**Limiter decisions and residual risks (Round 22).**
- *IP-level limiting is not implemented.* A database function cannot trust a client-supplied IP, and the app server
  cannot share a durable counter across serverless instances. Either would be a bypass or a privacy risk. The limiter
  is keyed on `auth.uid()` only. Residual: one actor with many accounts can probe at a higher total rate. Recommended
  mitigation: edge rate limiting at the platform layer (Vercel firewall rules for the registration routes, and Supabase
  network and auth rate limits). This needs owner action and is not claimed as in place.
- *Retention is not scheduled.* `prune_player_lookup_attempts(interval)` (default 7 days, service role only) exists and
  is tested on real PostgreSQL, but no scheduler calls it. Until one does, the log grows by one row per lookup. Counting
  windows read only the last 24 hours, so limits stay correct. The stored data is account, outcome and time. Recommended:
  a daily scheduled call under the service role, configured on the hosted project (not done here).

## Lock order

Every RPC acquires locks in this order, to avoid deadlocks:

1. tournament (`register_solo`, `register_squad`, `withdraw_registration`)
2. registration (`withdraw_registration`)
3. team (every squad-touching RPC; a squad withdrawal locks the team)
4. leader profile, then target profile (`invite_to_squad`)

`respond_to_squad_invitation` locks the invitation, then the team. The invitation is never locked after the team.

## Withdrawal policy

Withdrawal is allowed only while the tournament is `upcoming`, and before `registration_deadline`, both checked
after locks with `clock_timestamp()`. Cancelled and live tournaments return `WITHDRAWAL_CLOSED`. A withdrawn entry is
final: it cannot return to any other status (`WITHDRAWAL_IS_FINAL`), and it cannot be re-entered in the same
tournament, through a solo or a squad entry (`ALREADY_REGISTERED`, since per-tournament uniqueness holds).

## Lifecycle guards and what they do not stop

Triggers in `101100` enforce:

- withdrawal finality, and immutable registration identity (`REGISTRATION_IMMUTABLE`);
- no deletion of registrations, roster snapshots, or audit events (`REGISTRATION_RECORDS_ARE_PERMANENT`, `AUDIT_RECORDS_ARE_APPEND_ONLY`);
- statement-level refusal of `TRUNCATE` on the three record tables (`registrations`, `registration_members`, `registration_events`), including with `CASCADE`;
- an invitation can be answered once, and its addressing fields never change.

**Limits of triggers (corrected).** Ordinary triggers stop client roles and `service_role`. They do **not** stop the
table owner or a superuser. The owner can run `ALTER TABLE ... DISABLE TRIGGER`, drop a trigger, replace a guard
function, or edit rows while triggers are disabled. Those actions leave no trace in this schema. The earlier wording
"cannot be bypassed" was wrong, and the header of `101100` now says so.

`TRUNCATE public.registrations` (without `CASCADE`) is also refused by PostgreSQL itself, because
`registration_events` and `registration_members` reference it.

### Tamper-evident audit: options evaluated

| Option | Detects owner edits | Cost | Decision |
| --- | --- | --- | --- |
| Triggers only (current) | No, for the owner | None | Kept as the enforcement layer |
| Hash chain in the table (each event stores the hash of the previous one, computed by a trigger) | Yes, if the chain head is checked somewhere the owner cannot write | Two columns, one trigger, a serialised insert | Not added now: the owner can recompute the whole chain, so it only helps with an external check |
| Periodic external anchor (publish the chain head to storage the owner cannot change) | Yes | New infrastructure and a job | Not added. Needs a decision on where the anchor lives |
| Database audit extension (pgaudit or similar) | Logs owner actions | Availability on hosted Supabase unverified | Not added. Verify before launch |

Decision for Round 10: no external infrastructure is added. The protection is enforcement for every role except the
owner, with the owner's limits documented here. Before launch, choose an external anchor or confirm a hosted audit
option, and record that choice.

## Rollback behaviour

- **R_E (`101100`)** removes the triggers and guard functions. It **refuses** to run when `registrations`,
  `registration_members`, `registration_events` or `squad_invitations` contain any row
  (`ROLLBACK_REFUSED_DATA_PRESENT`). There is no override switch. On a database with data, the guards stay.
  Removing them needs a separately reviewed archival process, outside these scripts.
- **R_D (`101000`)** drops the functions, the three new tables, and the `registration_deadline` column. It refuses when
  any `registrations`, `registration_members`, `registration_events` or `squad_invitations` row exists, or when any
  tournament has a deadline set. It never deletes entries. Run R_E first.
- Both scripts run in one transaction. A refusal rolls the transaction back, so a refused script changes nothing.

Migration 101000 and 101100 were edited in place during Round 10. They were never applied to a hosted database, so
the usual forward-only rule was not broken for shipped data. Any later change must be a new forward migration.

## Orphaned squad data

R_D leaves `teams` and `team_members` in place. Squads created with `create_squad` but never registered remain as
ordinary squads after rollback. Squads that were registered cannot be rolled back at all, because R_D refuses while
registrations exist. Squads are not deleted by any Milestone 4 path. Inactive squads (`teams.is_active = false`) are
hidden from `get_my_squads` and cannot receive invitations, but their rows remain.

## Other permissions

- Client RPCs: EXECUTE for `authenticated` only. `public`, `anon` and `service_role` are revoked explicitly.
- New tables: no privileges for `public`, `anon`, `authenticated`, or `service_role`. Access is only through RPCs.
- Trigger functions: no EXECUTE for any client role.
- Every new `SECURITY DEFINER` function pins `search_path = ''`.

## Verification (local PostgreSQL only)

`tests/db/milestone-4-registration.test.ts`, `milestone-4-security.test.ts`, `milestone-4-concurrency.test.ts`,
and the updated `migration-safety.test.ts` and `security-advisor.test.ts`. These run against a local PostgreSQL 17
cluster through the existing harness. They are **not** a hosted Supabase test and not a real-PostgREST end-to-end test.
