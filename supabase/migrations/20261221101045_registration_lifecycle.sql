-- TECH GAMER — Milestone 4: registration lifecycle guards.
-- Forward-only. Depends on 20261218101000. Adds triggers only; no table data is changed.
--
-- Guards apply to EVERY role, including the table owner and service_role. There is no admin override:
--   * A withdrawn registration can never return to any other status (finality).
--   * Registration identity (tournament, format, player, team, snapshots) is immutable.
--   * Registration records, roster snapshots and audit events are append-only and cannot be deleted or truncated.
--
-- What these triggers do NOT stop: a table owner or superuser can ALTER TABLE ... DISABLE TRIGGER, drop a trigger,
-- or change these functions. Triggers stop ordinary client and service roles, not the database owner. Tamper evidence
-- for that case is a separate decision (see docs/MILESTONE_4_REGISTRATION.md): no external infrastructure is added here.
--   * An invitation can be answered once.
--
-- Lock impact: CREATE TRIGGER takes a brief lock on each guarded table. Tables are small at launch.
-- Trigger functions keep EXECUTE revoked from client roles (triggers fire without that check).

begin;

-- ---------------------------------------------------------------------------
-- Registrations: finality, identity immutability, no deletion.
-- ---------------------------------------------------------------------------
create or replace function public.guard_registrations_lifecycle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'REGISTRATION_RECORDS_ARE_PERMANENT';
  end if;

  if new.tournament_id is distinct from old.tournament_id
     or new.format is distinct from old.format
     or new.player_id is distinct from old.player_id
     or new.team_id is distinct from old.team_id
     or new.public_player_id_snapshot is distinct from old.public_player_id_snapshot
     or new.ign_snapshot is distinct from old.ign_snapshot
     or new.uid_snapshot is distinct from old.uid_snapshot
     or new.team_name_snapshot is distinct from old.team_name_snapshot
     or new.created_at is distinct from old.created_at then
    raise exception 'REGISTRATION_IMMUTABLE';
  end if;

  -- Withdrawal is final: a withdrawn entry stays withdrawn for everyone, including the owner role.
  if old.status = 'withdrawn' and new.status is distinct from 'withdrawn' then
    raise exception 'WITHDRAWAL_IS_FINAL';
  end if;

  return new;
end;
$$;

drop trigger if exists registrations_guard_lifecycle on public.registrations;
create trigger registrations_guard_lifecycle
  before update or delete on public.registrations
  for each row execute function public.guard_registrations_lifecycle();

-- ---------------------------------------------------------------------------
-- Append-only records: audit events and roster snapshots (and the registration records above, for TRUNCATE).
-- ---------------------------------------------------------------------------
create or replace function public.guard_registration_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'AUDIT_RECORDS_ARE_APPEND_ONLY';
end;
$$;

-- TRUNCATE skips row triggers, so it needs its own statement-level guard.
create or replace function public.guard_registration_no_truncate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'REGISTRATION_RECORDS_ARE_PERMANENT';
end;
$$;

drop trigger if exists registrations_no_truncate on public.registrations;
create trigger registrations_no_truncate
  before truncate on public.registrations
  for each statement execute function public.guard_registration_no_truncate();

drop trigger if exists registration_events_append_only on public.registration_events;
create trigger registration_events_append_only
  before update or delete on public.registration_events
  for each row execute function public.guard_registration_append_only();

drop trigger if exists registration_events_no_truncate on public.registration_events;
create trigger registration_events_no_truncate
  before truncate on public.registration_events
  for each statement execute function public.guard_registration_append_only();

drop trigger if exists registration_members_append_only on public.registration_members;
create trigger registration_members_append_only
  before update or delete on public.registration_members
  for each row execute function public.guard_registration_append_only();

drop trigger if exists registration_members_no_truncate on public.registration_members;
create trigger registration_members_no_truncate
  before truncate on public.registration_members
  for each statement execute function public.guard_registration_append_only();

-- ---------------------------------------------------------------------------
-- Invitations: answered once, and the addressing fields never change.
-- ---------------------------------------------------------------------------
create or replace function public.guard_squad_invitations()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status <> 'pending' then
    raise exception 'INVITATION_ALREADY_ANSWERED';
  end if;
  if new.team_id is distinct from old.team_id
     or new.invited_player_id is distinct from old.invited_player_id
     or new.invited_by is distinct from old.invited_by
     or new.created_at is distinct from old.created_at then
    raise exception 'INVITATION_IMMUTABLE';
  end if;
  return new;
end;
$$;

drop trigger if exists squad_invitations_guard on public.squad_invitations;
create trigger squad_invitations_guard
  before update on public.squad_invitations
  for each row execute function public.guard_squad_invitations();

-- Trigger functions are never called through the API.
revoke all on function public.guard_registrations_lifecycle() from public, anon, authenticated, service_role;
revoke all on function public.guard_registration_append_only() from public, anon, authenticated, service_role;
revoke all on function public.guard_registration_no_truncate() from public, anon, authenticated, service_role;
revoke all on function public.guard_squad_invitations() from public, anon, authenticated, service_role;

commit;
