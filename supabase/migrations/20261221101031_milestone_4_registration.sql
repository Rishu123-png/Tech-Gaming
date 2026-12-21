-- TECH GAMER — Milestone 4: Solo and Squad registration (schema and RPCs).
-- Forward-only. Does not edit any applied migration. Lifecycle guards are in 20261218101100.
--
-- Rules implemented here
--   * A player has at most one entry per tournament row. Solo and Squad rows are independent.
--   * A squad is exactly four players. The leader registers the whole roster.
--   * A player can enter a given tournament only once, through any squad, and never again after
--     a withdrawal. Enforced by a unique index on registration_members that is never cleared.
--   * Registration and withdrawal are allowed only while the tournament is 'upcoming' and before
--     registration_deadline, measured on the database clock (clock_timestamp(), read after locks).
--   * Only the solo player or the squad leader can withdraw. Withdrawal is final (see 101100).
--   * Every eligibility gate is checked in the database, not only in the UI.
--
-- Lock impact: ADD COLUMN (nullable, no default) and CREATE TABLE only. No table rewrites.
-- Ownership/ACL: new tables are revoked from public, anon and authenticated, and RLS is enabled.
--   Client access is function-only. New functions are EXECUTE for authenticated only.

begin;

-- ---------------------------------------------------------------------------
-- 1. Tournament registration window (owner-set, explicit deadline).
-- ---------------------------------------------------------------------------
alter table public.tournaments add column if not exists registration_deadline timestamptz;

alter table public.tournaments drop constraint if exists tournaments_deadline_before_start;
alter table public.tournaments add constraint tournaments_deadline_before_start check (
  registration_deadline is null or starts_at is null or registration_deadline <= starts_at
);

-- ---------------------------------------------------------------------------
-- 2. Squad invitations. Only the leader invites; only the invited player answers.
-- ---------------------------------------------------------------------------
create table if not exists public.squad_invitations (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  invited_player_id uuid not null references public.profiles (id) on delete cascade,
  invited_by uuid not null references public.profiles (id) on delete restrict,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'expired')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint squad_invitations_review_consistent check (
    (status = 'pending' and responded_at is null) or (status <> 'pending' and responded_at is not null)
  )
);

-- At most one open invitation per squad and player.
create unique index if not exists squad_invitations_one_pending_per_player
  on public.squad_invitations (team_id, invited_player_id)
  where status = 'pending';

create index if not exists squad_invitations_invited_idx on public.squad_invitations (invited_player_id);
create index if not exists squad_invitations_inviter_idx on public.squad_invitations (invited_by, created_at);

-- ---------------------------------------------------------------------------
-- 3. Registration roster. One row per player per entry. Rows are never deleted or edited (101100),
--    so a withdrawn player keeps their entry in that tournament.
-- ---------------------------------------------------------------------------
create table if not exists public.registration_members (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations (id) on delete restrict,
  tournament_id uuid not null references public.tournaments (id) on delete restrict,
  player_id uuid not null references public.profiles (id) on delete restrict,
  role text not null check (role in ('solo', 'leader', 'member')),
  -- Snapshots at the moment of registration. Later IGN or UID changes do not rewrite them.
  public_id_snapshot text not null,
  ign_snapshot text not null,
  uid_snapshot text not null,
  created_at timestamptz not null default now(),
  constraint registration_members_registration_player_key unique (registration_id, player_id),
  -- Finality: one entry per player per tournament, across all squads and withdrawals.
  constraint registration_members_one_per_tournament_player unique (tournament_id, player_id)
);

create index if not exists registration_members_player_idx on public.registration_members (player_id);

-- ---------------------------------------------------------------------------
-- 4. Registration audit events (append-only, enforced in 101100).
-- ---------------------------------------------------------------------------
create table if not exists public.registration_events (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations (id) on delete restrict,
  tournament_id uuid not null references public.tournaments (id) on delete restrict,
  event_type text not null check (event_type in ('registered', 'withdrawn')),
  actor_id uuid not null references public.profiles (id) on delete restrict,
  occurred_at timestamptz not null default now()
);

create index if not exists registration_events_registration_idx on public.registration_events (registration_id);

-- Client roles have no direct access to the new tables. RLS is on as a second layer.
alter table public.squad_invitations enable row level security;
alter table public.registration_members enable row level security;
alter table public.registration_events enable row level security;

revoke all on public.squad_invitations from public, anon, authenticated;
revoke all on public.registration_members from public, anon, authenticated;
revoke all on public.registration_events from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Eligibility. Returns the first unmet requirement, or NULL when the player is eligible.
--    Internal helper: called only from the definer RPCs below. No client EXECUTE.
-- ---------------------------------------------------------------------------
create or replace function public.registration_ineligibility(p_user uuid)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when p.id is null then 'PROFILE_NOT_FOUND'
    when p.account_status <> 'active' then 'ACCOUNT_NOT_ACTIVE'
    when p.onboarding_completed_at is null then 'ONBOARDING_INCOMPLETE'
    when p.email_verified_at is null then 'EMAIL_NOT_VERIFIED'
    when p.player_name is null then 'PLAYER_NAME_REQUIRED'
    when p.free_fire_ign is null then 'IGN_REQUIRED'
    when p.free_fire_uid is null then 'UID_REQUIRED'
    when p.instagram_username is null and p.kick_username is null then 'SOCIAL_HANDLE_REQUIRED'
    else null
  end
  from (select 1) as one
  left join public.profiles p on p.id = p_user;
$$;

-- ---------------------------------------------------------------------------
-- 6. Squads.
-- ---------------------------------------------------------------------------
create or replace function public.create_squad(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_reason text;
  v_team uuid;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if v_name !~ '^[A-Za-z0-9](?:[A-Za-z0-9 ._-]{0,30}[A-Za-z0-9])?$' or char_length(v_name) < 2 then
    raise exception 'SQUAD_NAME_INVALID';
  end if;

  -- Serialise this player's squad actions with the profile row.
  perform 1 from public.profiles p where p.id = v_user for update;

  v_reason := public.registration_ineligibility(v_user);
  if v_reason is not null then
    raise exception '%', v_reason;
  end if;

  begin
    insert into public.teams (name, leader_id) values (v_name, v_user) returning id into v_team;
  exception when unique_violation then
    raise exception 'SQUAD_NAME_TAKEN';
  end;

  insert into public.team_members (team_id, user_id, role) values (v_team, v_user, 'leader');
  return v_team;
end;
$$;

-- Uniform answer for unknown, self, or ineligible targets: a stranger cannot tell them apart.
-- ALREADY_MEMBER and ALREADY_INVITED are returned only after an eligible target has been found.
-- Invitations. Limits are enforced here, under locks, so concurrent calls cannot exceed them.
-- Locks are taken in this order everywhere: tournament -> registration -> team -> leader profile -> target profile.
-- Caps (pending invitations, invitation rate) use clock_timestamp() read AFTER the locks are held.
-- Limits (constants): 10 invitations per leader per hour, 30 per leader per day,
-- 3 pending per squad, 3 pending per target player, invitations expire 7 days after creation.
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

-- The invited player accepts or declines. Accepting requires eligibility, a live squad led by an
-- active leader, and a free seat. Seats are checked under the team lock, so only one of two
-- competing acceptances for the last seat can succeed.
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

-- Pending invitations addressed to the signed-in player. No account identifiers are returned.
create or replace function public.list_my_squad_invitations()
returns table (invitation_id uuid, team_name text, leader_public_id text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, t.name, lp.public_id, i.created_at
    from public.squad_invitations i
    join public.teams t on t.id = i.team_id
    join public.profiles lp on lp.id = t.leader_id
   where i.invited_player_id = auth.uid()
     and i.status = 'pending'
     and i.created_at > clock_timestamp() - interval '7 days'
     and t.is_active
     and lp.account_status = 'active'
   order by i.created_at desc;
$$;

-- The signed-in player's squads, with roster (Player ID, IGN, role). Never UIDs or account ids.
-- Leaders also see pending invitations for their squad (Player ID only).
create or replace function public.get_my_squads()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'team_id', t.id,
      'name', t.name,
      'role', tm.role,
      'members', (
        select coalesce(jsonb_agg(
          jsonb_build_object('public_id', mp.public_id, 'free_fire_ign', mp.free_fire_ign, 'role', mm.role)
          order by mp.public_id
        ), '[]'::jsonb)
          from public.team_members mm
          join public.profiles mp on mp.id = mm.user_id
         where mm.team_id = t.id
      ),
      'invitations', case when tm.role = 'leader' then (
        select coalesce(jsonb_agg(
          jsonb_build_object('invitation_id', i.id, 'public_id', ip.public_id)
          order by i.created_at
        ), '[]'::jsonb)
          from public.squad_invitations i
          join public.profiles ip on ip.id = i.invited_player_id
         where i.team_id = t.id and i.status = 'pending' and i.created_at > clock_timestamp() - interval '7 days'
      ) else '[]'::jsonb end
    )
    order by t.name
  ), '[]'::jsonb)
  from public.team_members tm
  join public.teams t on t.id = tm.team_id
  where tm.user_id = auth.uid() and t.is_active;
$$;

-- ---------------------------------------------------------------------------
-- 7. Registration.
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

-- The squad leader registers the whole four-player roster. Each player may appear in one entry
-- per tournament, so a second squad cannot register a player who is already entered.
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

-- Only the solo player or the squad leader can withdraw. Unknown and not-yours look the same.
-- Withdrawal is allowed only while the tournament is 'upcoming' (not cancelled, not live) and before
-- registration_deadline, both read with clock_timestamp() AFTER the locks are held.
-- Lock order: tournament -> registration -> team (the same order as register_squad).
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

-- The signed-in player's entries, solo and squad, with the roster snapshot (no UIDs).
create or replace function public.get_my_registrations()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', r.id,
      'format', r.format,
      'status', r.status,
      'created_at', r.created_at,
      'tournament_title', tn.title,
      'registration_deadline', tn.registration_deadline,
      'team_name', r.team_name_snapshot,
      'can_withdraw', coalesce(
        r.status <> 'withdrawn'
        and tn.status = 'upcoming'
        and clock_timestamp() < tn.registration_deadline
        and (
          (r.format = 'solo' and r.player_id = auth.uid())
          or (r.format = 'squad' and exists (
                select 1 from public.teams t where t.id = r.team_id and t.leader_id = auth.uid()
              ))
        ),
        false
      ),
      'roster', (
        select coalesce(jsonb_agg(
          jsonb_build_object('public_id', m.public_id_snapshot, 'free_fire_ign', m.ign_snapshot, 'role', m.role)
          order by m.public_id_snapshot
        ), '[]'::jsonb)
          from public.registration_members m
         where m.registration_id = r.id
      )
    )
    order by r.created_at desc
  ), '[]'::jsonb)
  from public.registrations r
  join public.tournaments tn on tn.id = r.tournament_id
  where r.player_id = auth.uid()
     or r.team_id in (select tm.team_id from public.team_members tm where tm.user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- 8. Function permissions: explicit allow-list for authenticated only.
-- ---------------------------------------------------------------------------
revoke all on function public.registration_ineligibility(uuid) from public, anon, authenticated, service_role;
revoke all on public.squad_invitations from service_role;
revoke all on public.registration_members from service_role;
revoke all on public.registration_events from service_role;

revoke all on function public.create_squad(text) from public, anon, service_role;
revoke all on function public.invite_to_squad(uuid, text) from public, anon, service_role;
revoke all on function public.respond_to_squad_invitation(uuid, boolean) from public, anon, service_role;
revoke all on function public.list_my_squad_invitations() from public, anon, service_role;
revoke all on function public.get_my_squads() from public, anon, service_role;
revoke all on function public.register_solo(uuid) from public, anon, service_role;
revoke all on function public.register_squad(uuid, uuid) from public, anon, service_role;
revoke all on function public.withdraw_registration(uuid) from public, anon, service_role;
revoke all on function public.get_my_registrations() from public, anon, service_role;

grant execute on function public.create_squad(text) to authenticated;
grant execute on function public.invite_to_squad(uuid, text) to authenticated;
grant execute on function public.respond_to_squad_invitation(uuid, boolean) to authenticated;
grant execute on function public.list_my_squad_invitations() to authenticated;
grant execute on function public.get_my_squads() to authenticated;
grant execute on function public.register_solo(uuid) to authenticated;
grant execute on function public.register_squad(uuid, uuid) to authenticated;
grant execute on function public.withdraw_registration(uuid) to authenticated;
grant execute on function public.get_my_registrations() to authenticated;

commit;
