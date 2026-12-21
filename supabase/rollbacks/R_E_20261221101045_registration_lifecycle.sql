-- ROLLBACK for Migration 20261221101045 (registration lifecycle guards).
--
-- Removes the lifecycle triggers and guard functions, which weakens withdrawal finality and
-- append-only audit. Because that protection is lost, this rollback REFUSES to run whenever
-- registration, roster, audit, or invitation data exists. There is no override switch.
-- To remove the guards on a database that holds data, the data must first be removed by a
-- reviewed, separately approved archival process. That process is outside this rollback.
begin;

do $$
begin
  if exists (select 1 from public.registrations)
     or exists (select 1 from public.registration_members)
     or exists (select 1 from public.registration_events)
     or exists (select 1 from public.squad_invitations) then
    raise exception 'ROLLBACK_REFUSED_DATA_PRESENT: registration, roster, audit, or invitation data exists; lifecycle guards are kept';
  end if;
end;
$$;

drop trigger if exists squad_invitations_guard on public.squad_invitations;
drop trigger if exists registration_members_no_truncate on public.registration_members;
drop trigger if exists registration_members_append_only on public.registration_members;
drop trigger if exists registration_events_no_truncate on public.registration_events;
drop trigger if exists registration_events_append_only on public.registration_events;
drop trigger if exists registrations_no_truncate on public.registrations;
drop trigger if exists registrations_guard_lifecycle on public.registrations;

drop function if exists public.guard_squad_invitations();
drop function if exists public.guard_registration_append_only();
drop function if exists public.guard_registrations_lifecycle();
drop function if exists public.guard_registration_no_truncate();

commit;
