-- TECH GAMER — Round 13: squad consent and registration hardening.
-- Forward-only. Depends on 20261218101200. Does not edit any applied migration.
--
-- Findings addressed (from the Round 9/12 review of 20261218101000 and 20261218101100):
--   H1  player_directory / public_player_profiles were readable by anon, allowing unlimited Player ID
--       enumeration. Client read access is removed. No client code reads these objects; the invitation
--       flow resolves Player IDs inside SECURITY DEFINER RPCs.
--   M1  A leader could re-invite a player immediately after a decline or expiry. Re-invites to the same
--       squad are blocked for 7 days after a decline/expiry, and each player is capped at 5 invitations
--       (any squad, any status) per 7 days.
--   M2  Roster members did not consent to squad registration. New table registration_consents: each
--       member grants (and may revoke, before registration exists) consent for a squad's entry in one
--       tournament. register_squad refuses unless all four members have current consent.
--       Withdrawal stays leader-only, as specified; see the report.
--   L1  register_solo / register_squad checked eligibility without locking profile rows. Profiles are
--       now locked (ascending id) before the eligibility check.
--   L2  withdraw_registration relied on the `found` flag left by an earlier SELECT INTO. Replaced by an
--       explicit boolean.
--   L3  Stale pending invitations could not be declined. A stale decline now records 'declined'.
--   L4  ROSTER_NOT_ELIGIBLE no longer exposes a teammate's ineligibility reason.
--   L5  Team members could read teams.leader_id. Authenticated column grant now excludes leader_id.
--   L6  Withdrawal now refuses non-active accounts in the database, not only in the UI.
--   L7  Lock order is fixed everywhere: tournament -> team -> profiles (ascending id) -> invitations.
--       respond_to_squad_invitation previously locked invitation -> team, which could deadlock with the
--       stale-invitation sweep in invite_to_squad.
--
-- Lock impact: CREATE TABLE and function replacement only. No table rewrites.
-- Ownership/ACL: registration_consents is revoked from public, anon, authenticated, service_role, RLS on.
-- Rollback: R_G_20261218101300_registration_consent_and_hardening.sql. It refuses while consent data exists,
-- and otherwise restores the 20261218101000 function bodies and the previous grants exactly.

begin;

-- ---------------------------------------------------------------------------
-- 1. Consent to squad registration (one row per member per squad per tournament).
-- ---------------------------------------------------------------------------
create table if not exists public.registration_consents (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete restrict,
  team_id uuid not null references public.teams (id) on delete restrict,
  player_id uuid not null references public.profiles (id) on delete restrict,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint registration_consents_one_per_member unique (tournament_id, team_id, player_id),
  constraint registration_consents_revoke_after_grant check (revoked_at is null or revoked_at >= granted_at)
);

alter table public.registration_consents enable row level security;
revoke all on public.registration_consents from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Invitations (M1, L1, L3, L7).
-- ---------------------------------------------------------------------------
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
  v_target_id uuid;
  v_now timestamptz;
  v_count integer;
  v_invitation uuid;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  -- 1. Team first (lock order: team -> profiles ascending by id -> invitations).
  select * into v_team from public.teams t where t.id = p_team_id for update;
  if not found or v_team.leader_id <> v_user or not v_team.is_active then
    raise exception 'TEAM_NOT_FOUND';
  end if;

  -- 2. Resolve the target without locking. Invalid or unknown targets resolve to NULL and get the
  --    same PLAYER_UNAVAILABLE answer as every other refusal below.
  if p_player_public_id is not null and p_player_public_id ~ '^TG-[0-9]{6}$' then
    select p.id into v_target_id from public.profiles p where p.public_id = p_player_public_id;
  end if;

  -- 3. Lock the leader and target profiles in ascending id order (no lock-order inversion between
  --    two leaders inviting each other).
  if v_target_id is not null and v_target_id <> v_user then
    perform 1 from public.profiles p where p.id = least(v_user, v_target_id) for update;
    perform 1 from public.profiles p where p.id = greatest(v_user, v_target_id) for update;
  else
    perform 1 from public.profiles p where p.id = v_user for update;
  end if;

  select * into v_leader from public.profiles p where p.id = v_user;
  if v_leader.account_status <> 'active' then
    raise exception 'ACCOUNT_NOT_ACTIVE';
  end if;

  v_now := clock_timestamp();

  -- Expire stale invitations for this squad before counting.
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

  -- Uniform refusal from here on: unknown, self, ineligible, already a member, already invited,
  -- declined or expired for this squad in the last 7 days, and per-player cap all look the same.
  if v_target_id is null or v_target_id = v_user then
    raise exception 'PLAYER_UNAVAILABLE';
  end if;

  select * into v_target from public.profiles p where p.id = v_target_id;
  if not found or public.registration_ineligibility(v_target.id) is not null then
    raise exception 'PLAYER_UNAVAILABLE';
  end if;

  if exists (select 1 from public.team_members tm where tm.team_id = p_team_id and tm.user_id = v_target.id)
     or exists (select 1 from public.squad_invitations i
                 where i.team_id = p_team_id and i.invited_player_id = v_target.id and i.status = 'pending')
     or exists (select 1 from public.squad_invitations i
                 where i.team_id = p_team_id and i.invited_player_id = v_target.id
                   and i.status in ('declined', 'expired') and i.created_at > v_now - interval '7 days')
     or (select count(*) from public.squad_invitations i
          where i.invited_player_id = v_target.id and i.status = 'pending' and i.created_at > v_now - interval '7 days') >= 3
     or (select count(*) from public.squad_invitations i
          where i.invited_player_id = v_target.id and i.created_at > v_now - interval '7 days') >= 5 then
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
  v_team_id uuid;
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

  -- The team id is immutable, so it can be read before locking. Lock order: team -> invitation -> profile.
  select i.team_id into v_team_id from public.squad_invitations i
   where i.id = p_invitation_id and i.invited_player_id = v_user;
  if not found then
    raise exception 'INVITATION_NOT_FOUND';
  end if;

  select * into v_team from public.teams t where t.id = v_team_id for update;
  select * into v_invitation from public.squad_invitations i where i.id = p_invitation_id for update;
  if not found or v_invitation.invited_player_id <> v_user or v_invitation.status <> 'pending'
     or v_invitation.team_id <> v_team.id or not v_team.is_active then
    raise exception 'INVITATION_NOT_FOUND';
  end if;

  v_now := clock_timestamp();
  if v_invitation.created_at <= v_now - interval '7 days' then
    -- Stale: a player may still decline it (L3). Accepting is refused.
    if not coalesce(p_accept, false) then
      update public.squad_invitations set status = 'declined', responded_at = v_now where id = p_invitation_id;
      return;
    end if;
    raise exception 'INVITATION_EXPIRED';
  end if;

  if not coalesce(p_accept, false) then
    update public.squad_invitations set status = 'declined', responded_at = v_now where id = p_invitation_id;
    return;
  end if;

  -- Lock the accepting player's profile before the eligibility check (L1).
  perform 1 from public.profiles p where p.id = v_user for update;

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

-- ---------------------------------------------------------------------------
-- 3. Registration (L1, L4, M2).
-- ---------------------------------------------------------------------------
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

  -- Lock the profile before the eligibility check (L1).
  select * into v_profile from public.profiles p where p.id = v_user for update;

  v_reason := public.registration_ineligibility(v_user);
  if v_reason is not null then
    raise exception '%', v_reason;
  end if;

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

  -- Lock every roster profile in ascending id order (L1), then check eligibility.
  for v_member in
    select tm.user_id from public.team_members tm where tm.team_id = p_team_id order by tm.user_id
  loop
    perform 1 from public.profiles p where p.id = v_member.user_id for update;
  end loop;

  for v_member in
    select tm.user_id from public.team_members tm where tm.team_id = p_team_id
  loop
    v_reason := public.registration_ineligibility(v_member.user_id);
    if v_reason is not null then
      -- L4: no reason is returned, so a leader cannot learn a teammate's account state.
      raise exception 'ROSTER_NOT_ELIGIBLE';
    end if;
  end loop;

  -- M2: every roster member must have current consent for this squad's entry.
  select count(*) into v_count
    from public.registration_consents c
    join public.team_members tm on tm.team_id = c.team_id and tm.user_id = c.player_id
   where c.tournament_id = p_tournament_id and c.team_id = p_team_id and c.revoked_at is null;
  if v_count <> 4 then
    raise exception 'ROSTER_CONSENT_REQUIRED';
  end if;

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

-- ---------------------------------------------------------------------------
-- 4. Withdrawal (L2, L6). Still leader-only for squads, as specified.
-- ---------------------------------------------------------------------------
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
  v_team_found boolean := false;
  v_account_status text;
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
    v_team_found := found;
  end if;

  v_authorised := (v_reg.format = 'solo' and v_reg.player_id = v_user)
    or (v_reg.format = 'squad' and v_team_found and v_team.leader_id = v_user);
  if not v_authorised then
    raise exception 'REGISTRATION_NOT_FOUND';
  end if;

  -- L6: the caller's account must be active in the database, not only in the UI.
  select p.account_status into v_account_status from public.profiles p where p.id = v_user for update;
  if v_account_status is distinct from 'active' then
    raise exception 'ACCOUNT_NOT_ACTIVE';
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

-- ---------------------------------------------------------------------------
-- 5. Consent RPCs (M2). Only current squad members can consent for their squad.
-- ---------------------------------------------------------------------------
create or replace function public.grant_squad_registration_consent(p_tournament_id uuid, p_team_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_tournament public.tournaments%rowtype;
  v_team public.teams%rowtype;
  v_profile public.profiles%rowtype;
  v_reason text;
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
  if not found or not v_team.is_active
     or not exists (select 1 from public.team_members tm where tm.team_id = p_team_id and tm.user_id = v_user) then
    raise exception 'TEAM_NOT_FOUND';
  end if;

  if exists (select 1 from public.registrations r where r.tournament_id = p_tournament_id and r.team_id = p_team_id) then
    raise exception 'ALREADY_REGISTERED';
  end if;

  select * into v_profile from public.profiles p where p.id = v_user for update;
  v_reason := public.registration_ineligibility(v_user);
  if v_reason is not null then
    raise exception '%', v_reason;
  end if;

  insert into public.registration_consents (tournament_id, team_id, player_id)
  values (p_tournament_id, p_team_id, v_user)
  on conflict (tournament_id, team_id, player_id)
  do update set revoked_at = null, granted_at = clock_timestamp()
    where public.registration_consents.revoked_at is not null;
end;
$$;

create or replace function public.revoke_squad_registration_consent(p_tournament_id uuid, p_team_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_tournament public.tournaments%rowtype;
  v_team public.teams%rowtype;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  select * into v_tournament from public.tournaments t where t.id = p_tournament_id for update;
  if not found or v_tournament.format <> 'squad' or v_tournament.status = 'draft' then
    raise exception 'REGISTRATION_NOT_AVAILABLE';
  end if;

  select * into v_team from public.teams t where t.id = p_team_id for update;
  if not found or not exists (select 1 from public.team_members tm where tm.team_id = p_team_id and tm.user_id = v_user) then
    raise exception 'TEAM_NOT_FOUND';
  end if;

  if v_tournament.status <> 'upcoming' or v_tournament.registration_deadline is null
     or clock_timestamp() >= v_tournament.registration_deadline then
    raise exception 'REGISTRATION_CLOSED';
  end if;

  -- Once the squad is entered, its consents are part of the record and cannot be withdrawn.
  if exists (select 1 from public.registrations r where r.tournament_id = p_tournament_id and r.team_id = p_team_id) then
    raise exception 'ALREADY_REGISTERED';
  end if;

  update public.registration_consents
     set revoked_at = clock_timestamp()
   where tournament_id = p_tournament_id and team_id = p_team_id and player_id = v_user and revoked_at is null;
end;
$$;

-- Roster consent status for one squad. Members only. No UIDs and no account identifiers.
create or replace function public.get_squad_consent_status(p_tournament_id uuid, p_team_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not exists (
      select 1 from public.team_members tm where tm.team_id = p_team_id and tm.user_id = auth.uid()
    ) then null else jsonb_build_object(
      'tournament_id', tn.id,
      'team_id', t.id,
      'team_name', t.name,
      'is_leader', t.leader_id = auth.uid(),
      'window_open', tn.status = 'upcoming' and tn.registration_deadline is not null
                     and clock_timestamp() < tn.registration_deadline,
      'registered', exists (select 1 from public.registrations r
                             where r.tournament_id = tn.id and r.team_id = t.id),
      'members', (
        select coalesce(jsonb_agg(
          jsonb_build_object(
            'public_id', p.public_id,
            'free_fire_ign', p.free_fire_ign,
            'role', tm.role,
            'consented', exists (select 1 from public.registration_consents c
                                  where c.tournament_id = tn.id and c.team_id = t.id
                                    and c.player_id = tm.user_id and c.revoked_at is null)
          ) order by p.public_id
        ), '[]'::jsonb)
          from public.team_members tm
          join public.profiles p on p.id = tm.user_id
         where tm.team_id = t.id
      )
    ) end
    from public.teams t
    join public.tournaments tn on tn.id = p_tournament_id
   where t.id = p_team_id
  ;
$$;

-- ---------------------------------------------------------------------------
-- 6. Directory: remove client read access to Player IDs (H1).
-- ---------------------------------------------------------------------------
revoke select on public.player_directory from anon, authenticated;
revoke select on public.public_player_profiles from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. Teams: members may read squad identity, not the leader's account id (L5).
-- ---------------------------------------------------------------------------
revoke select on public.teams from authenticated;
grant select (id, name, is_active, created_at, updated_at) on public.teams to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Function permissions for the new RPCs.
-- ---------------------------------------------------------------------------
revoke all on function public.grant_squad_registration_consent(uuid, uuid) from public, anon, service_role;
revoke all on function public.revoke_squad_registration_consent(uuid, uuid) from public, anon, service_role;
revoke all on function public.get_squad_consent_status(uuid, uuid) from public, anon, service_role;
grant execute on function public.grant_squad_registration_consent(uuid, uuid) to authenticated;
grant execute on function public.revoke_squad_registration_consent(uuid, uuid) to authenticated;
grant execute on function public.get_squad_consent_status(uuid, uuid) to authenticated;

commit;
