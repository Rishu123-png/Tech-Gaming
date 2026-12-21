-- ROLLBACK for Migration 20261221101031 (Milestone 4 registration schema and RPCs).
-- Refuses to run if any registration, roster, audit or invitation data exists. It never deletes entries.
-- Apply 20261221101045's rollback (R_E) first, so the lifecycle guards are removed before this runs.
-- Teams and team_members created by create_squad are existing tables and are left in place.
-- Orphaned squad data: squads that were created but never registered remain in teams and team_members after this rollback.
begin;

do $$
begin
  if exists (select 1 from public.registrations)
     or exists (select 1 from public.registration_members)
     or exists (select 1 from public.registration_events)
     or exists (select 1 from public.squad_invitations) then
    raise exception 'ROLLBACK_REFUSED_DATA_PRESENT: Milestone 4 registration data exists; keep the schema';
  end if;
  if exists (select 1 from public.tournaments where registration_deadline is not null) then
    raise exception 'ROLLBACK_REFUSED_DATA_PRESENT: tournament registration deadlines are set';
  end if;
end;
$$;

drop function if exists public.get_my_registrations();
drop function if exists public.withdraw_registration(uuid);
drop function if exists public.register_squad(uuid, uuid);
drop function if exists public.register_solo(uuid);
drop function if exists public.get_my_squads();
drop function if exists public.list_my_squad_invitations();
drop function if exists public.respond_to_squad_invitation(uuid, boolean);
drop function if exists public.invite_to_squad(uuid, text);
drop function if exists public.create_squad(text);
drop function if exists public.registration_ineligibility(uuid);

drop table if exists public.registration_events;
drop table if exists public.registration_members;
drop table if exists public.squad_invitations;

alter table public.tournaments drop constraint if exists tournaments_deadline_before_start;
alter table public.tournaments drop column if exists registration_deadline;

commit;
