-- ROLLBACK for Migration 20261218101300 (squad consent and registration hardening).
--
-- Restores the 20261218101000 bodies of the five functions this migration replaced, drops the consent
-- RPCs and table, and restores the previous client grants on the directory and teams. Those grants
-- reopen the findings H1 and L5. Use only as an emergency measure.
--
-- REFUSES when consent data exists. There is no override switch.
-- Run this rollback before R_F, R_E and R_D.
begin;

do $$
begin
  if exists (select 1 from public.registration_consents) then
    raise exception 'ROLLBACK_REFUSED_DATA_PRESENT: squad consent records exist';
  end if;
end;
$$;

-- Restore the 20261218101000 function bodies (byte-identical to that migration).
create or replace function public.invite_to_squad(p_team_id uuid, p_player_public_id text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_team public.teams%rowtype;
  v_leader public.profiles%rowtype;
  v_target public.profiles%rowtype;
  v_now timestamptz;
  v_count integer;
  v_invitation uuid;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  select * into v_team from public.teams t where t.id = p_team_id for update;
  if not found or v_team.leader_id <> v_user or not v_team.is_active then
    raise exception 'TEAM_NOT_FOUND';
  end if;

  -- The leader's own row is locked: this serialises the leader's rate counters.
  select * into v_leader from public.profiles p where p.id = v_user for update;
  if v_leader.account_status <> 'active' then
    raise exception 'ACCOUNT_NOT_ACTIVE';
  end if;

  v_now := clock_timestamp();

  -- Expire stale invitations for this squad before counting (no row is trusted as pending once stale).
  update public.squad_invitations i
     set status = 'expired', responded_at = v_now
   where i.team_id = p_team_id and i.status = 'pending' and i.created_at <= v_now - interval '7 days';

  select count(*) into v_count from public.squad_invitations i
   where i.invited_by = v_user and i.created_at > v_now - interval '1 hour';
  if v_count >= 10 then
    raise exception 'INVITE_RATE_LIMITED';
  end if;
  select count(*) into v_count from public.squad_invitations i
   where i.invited_by = v_user and i.created_at > v_now - interval '1 day';
  if v_count >= 30 then
    raise exception 'INVITE_RATE_LIMITED';
  end if;

  select count(*) into v_count from public.team_members tm where tm.team_id = p_team_id;
  if v_count >= 4 then
    raise exception 'SQUAD_FULL';
  end if;

  select count(*) into v_count from public.squad_invitations i
   where i.team_id = p_team_id and i.status = 'pending';
  if v_count >= 3 then
    raise exception 'SQUAD_INVITATION_LIMIT';
  end if;

  -- Everything from here on answers with the SAME error whether or not the Player ID exists,
  -- is ineligible, is already a member, or is already invited. Those cases never differ to the caller.
  if p_player_public_id is null or p_player_public_id !~ '^TG-[0-9]{6}$' then
    raise exception 'PLAYER_UNAVAILABLE';
  end if;

  select * into v_target from public.profiles p where p.public_id = p_player_public_id;
  if not found or v_target.id = v_user or public.registration_ineligibility(v_target.id) is not null then
    raise exception 'PLAYER_UNAVAILABLE';
  end if;

  -- Serialise invitations to the same target across squads and leaders.
  perform 1 from public.profiles p where p.id = v_target.id for update;

  if exists (select 1 from public.team_members tm where tm.team_id = p_team_id and tm.user_id = v_target.id)
     or exists (select 1 from public.squad_invitations i
                 where i.team_id = p_team_id and i.invited_player_id = v_target.id and i.status = 'pending')
     or (select count(*) from public.squad_invitations i
          where i.invited_player_id = v_target.id and i.status = 'pending' and i.created_at > v_now - interval '7 days') >= 3 then
    raise exception 'PLAYER_UNAVAILABLE';
  end if;

  begin
    insert into public.squad_invitations (team_id, invited_player_id, invited_by, created_at)
    values (p_team_id, v_target.id, v_user, v_now)
    returning id into v_invitation;
  exception when unique_violation then
    raise exception 'PLAYER_UNAVAILABLE';
  end;

  return v_invitation;
end;
$$;

create or replace function public.respond_to_squad_invitation(p_invitation_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_invitation public.squad_invitations%rowtype;
  v_team public.teams%rowtype;
  v_leader_status text;
  v_reason text;
  v_count integer;
  v_now timestamptz;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  select * into v_invitation from public.squad_invitations i where i.id = p_invitation_id for update;
  if not found or v_invitation.invited_player_id <> v_user or v_invitation.status <> 'pending' then
    raise exception 'INVITATION_NOT_FOUND';
  end if;

  select * into v_team from public.teams t where t.id = v_invitation.team_id for update;
  if not found or not v_team.is_active then
    raise exception 'INVITATION_NOT_FOUND';
  end if;

  v_now := clock_timestamp();
  if v_invitation.created_at <= v_now - interval '7 days' then
    -- Stale: left as pending, filtered by age everywhere, and swept by the next invite to this squad.
    raise exception 'INVITATION_EXPIRED';
  end if;

  if not coalesce(p_accept, false) then
    update public.squad_invitations set status = 'declined', responded_at = v_now where id = p_invitation_id;
    return;
  end if;

  select account_status into v_leader_status from public.profiles p where p.id = v_team.leader_id;
  if v_leader_status is distinct from 'active' then
    raise exception 'TEAM_UNAVAILABLE';
  end if;

  v_reason := public.registration_ineligibility(v_user);
  if v_reason is not null then
    raise exception '%', v_reason;
  end if;

  select count(*) into v_count from public.team_members tm where tm.team_id = v_team.id;
  if v_count >= 4 then
    raise exception 'SQUAD_FULL';
  end if;

  begin
    insert into public.team_members (team_id, user_id, role) values (v_team.id, v_user, 'member');
  exception when unique_violation then
    raise exception 'ALREADY_MEMBER';
  end;

  update public.squad_invitations set status = 'accepted', responded_at = v_now where id = p_invitation_id;
end;
$$;

create or replace function public.register_solo(p_tournament_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_tournament public.tournaments%rowtype;
  v_profile public.profiles%rowtype;
  v_reason text;
  v_registration uuid;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  select * into v_tournament from public.tournaments t where t.id = p_tournament_id for update;
  if not found or v_tournament.format <> 'solo' or v_tournament.status = 'draft' then
    raise exception 'REGISTRATION_NOT_AVAILABLE';
  end if;
  if v_tournament.status <> 'upcoming' or v_tournament.registration_deadline is null
     or clock_timestamp() >= v_tournament.registration_deadline then
    raise exception 'REGISTRATION_CLOSED';
  end if;

  v_reason := public.registration_ineligibility(v_user);
  if v_reason is not null then
    raise exception '%', v_reason;
  end if;

  select * into v_profile from public.profiles p where p.id = v_user;

  begin
    insert into public.registrations (
      tournament_id, format, player_id, status,
      public_player_id_snapshot, ign_snapshot, uid_snapshot
    ) values (
      p_tournament_id, 'solo', v_user, 'submitted',
      v_profile.public_id, v_profile.free_fire_ign, v_profile.free_fire_uid
    ) returning id into v_registration;

    insert into public.registration_members (
      registration_id, tournament_id, player_id, role,
      public_id_snapshot, ign_snapshot, uid_snapshot
    ) values (
      v_registration, p_tournament_id, v_user, 'solo',
      v_profile.public_id, v_profile.free_fire_ign, v_profile.free_fire_uid
    );
  exception when unique_violation then
    raise exception 'ALREADY_REGISTERED';
  end;

  insert into public.registration_events (registration_id, tournament_id, event_type, actor_id)
  values (v_registration, p_tournament_id, 'registered', v_user);

  return v_registration;
end;
$$;

create or replace function public.register_squad(p_tournament_id uuid, p_team_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_tournament public.tournaments%rowtype;
  v_team public.teams%rowtype;
  v_member record;
  v_reason text;
  v_count integer;
  v_registration uuid;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  select * into v_tournament from public.tournaments t where t.id = p_tournament_id for update;
  if not found or v_tournament.format <> 'squad' or v_tournament.status = 'draft' then
    raise exception 'REGISTRATION_NOT_AVAILABLE';
  end if;
  if v_tournament.status <> 'upcoming' or v_tournament.registration_deadline is null
     or clock_timestamp() >= v_tournament.registration_deadline then
    raise exception 'REGISTRATION_CLOSED';
  end if;

  select * into v_team from public.teams t where t.id = p_team_id for update;
  if not found or v_team.leader_id <> v_user or not v_team.is_active then
    raise exception 'TEAM_NOT_FOUND';
  end if;

  select count(*) into v_count from public.team_members tm where tm.team_id = p_team_id;
  if v_count <> 4 then
    raise exception 'SQUAD_NOT_FULL';
  end if;

  -- Every roster member must be eligible. Validation finishes before any row is written.
  for v_member in
    select tm.user_id from public.team_members tm where tm.team_id = p_team_id
  loop
    v_reason := public.registration_ineligibility(v_member.user_id);
    if v_reason is not null then
      raise exception 'ROSTER_NOT_ELIGIBLE' using detail = v_reason;
    end if;
  end loop;

  begin
    insert into public.registrations (
      tournament_id, format, team_id, status, team_name_snapshot
    ) values (
      p_tournament_id, 'squad', p_team_id, 'submitted', v_team.name
    ) returning id into v_registration;

    for v_member in
      select tm.user_id, tm.role, p.public_id, p.free_fire_ign, p.free_fire_uid
        from public.team_members tm
        join public.profiles p on p.id = tm.user_id
       where tm.team_id = p_team_id
    loop
      insert into public.registration_members (
        registration_id, tournament_id, player_id, role,
        public_id_snapshot, ign_snapshot, uid_snapshot
      ) values (
        v_registration, p_tournament_id, v_member.user_id, v_member.role,
        v_member.public_id, v_member.free_fire_ign, v_member.free_fire_uid
      );
    end loop;
  exception when unique_violation then
    raise exception 'ALREADY_REGISTERED';
  end;

  insert into public.registration_events (registration_id, tournament_id, event_type, actor_id)
  values (v_registration, p_tournament_id, 'registered', v_user);

  return v_registration;
end;
$$;

create or replace function public.withdraw_registration(p_registration_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_tournament_id uuid;
  v_tournament public.tournaments%rowtype;
  v_reg public.registrations%rowtype;
  v_team public.teams%rowtype;
  v_authorised boolean;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  -- Find the tournament without locking the registration, so the lock order stays tournament first.
  select r.tournament_id into v_tournament_id from public.registrations r where r.id = p_registration_id;
  if not found then
    raise exception 'REGISTRATION_NOT_FOUND';
  end if;

  select * into v_tournament from public.tournaments t where t.id = v_tournament_id for update;
  select * into v_reg from public.registrations r where r.id = p_registration_id for update;
  if not found then
    raise exception 'REGISTRATION_NOT_FOUND';
  end if;

  if v_reg.format = 'squad' then
    select * into v_team from public.teams t where t.id = v_reg.team_id for update;
  end if;

  v_authorised := (v_reg.format = 'solo' and v_reg.player_id = v_user)
    or (v_reg.format = 'squad' and found and v_team.leader_id = v_user);
  if not v_authorised then
    raise exception 'REGISTRATION_NOT_FOUND';
  end if;

  if v_reg.status = 'withdrawn' then
    raise exception 'ALREADY_WITHDRAWN';
  end if;

  if v_tournament.status <> 'upcoming'
     or v_tournament.registration_deadline is null
     or clock_timestamp() >= v_tournament.registration_deadline then
    raise exception 'WITHDRAWAL_CLOSED';
  end if;

  update public.registrations set status = 'withdrawn' where id = p_registration_id;

  insert into public.registration_events (registration_id, tournament_id, event_type, actor_id)
  values (p_registration_id, v_reg.tournament_id, 'withdrawn', v_user);
end;
$$;

drop function if exists public.get_squad_consent_status(uuid, uuid);
drop function if exists public.revoke_squad_registration_consent(uuid, uuid);
drop function if exists public.grant_squad_registration_consent(uuid, uuid);

drop table if exists public.registration_consents;

-- Restore previous client grants (H1, L5 reopened).
grant select on public.teams to authenticated;
grant select (public_id, player_name, free_fire_ign) on public.player_directory to anon, authenticated;
grant select on public.public_player_profiles to anon, authenticated;

commit;
