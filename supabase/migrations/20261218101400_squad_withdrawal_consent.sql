-- TECH GAMER — Round 14: four-member consent for squad withdrawal.
-- Forward-only. Depends on 20261218101300. Adds two tables, guards and three RPCs, and replaces two functions.
--
-- Rule: a squad entry is withdrawn only when ALL FOUR registered members approve a request raised by the leader.
--   * The leader raises a request (request_squad_withdrawal). The leader is one of the four and must approve too.
--   * Each registered member decides once (respond_to_withdrawal_request). Any decline cancels the request.
--   * Registration status changes to 'withdrawn' only in the transaction that records the fourth approval.
--   * A request expires 72 hours after it is raised, or at the registration deadline if that is sooner.
--     An expired request can never be approved; a new leader request closes it first.
--   * withdraw_registration refuses squad entries (SQUAD_WITHDRAWAL_REQUIRES_CONSENT). No other RPC or table
--     path can change a squad entry to 'withdrawn' for a client role.
--
-- Tables are client-revoked with RLS on. Guards apply to every role except the table owner (see 101100 header).
-- Lock order in every function here: tournament -> registration -> request -> caller profile.
-- Rollback: R_H_20261218101400_squad_withdrawal_consent.sql. It refuses while any request exists.

begin;

-- ---------------------------------------------------------------------------
-- 1. Withdrawal requests (one open request per entry; resolved requests are final).
-- ---------------------------------------------------------------------------
create table if not exists public.withdrawal_requests (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations (id) on delete restrict,
  tournament_id uuid not null references public.tournaments (id) on delete restrict,
  team_id uuid not null references public.teams (id) on delete restrict,
  requested_by uuid not null references public.profiles (id) on delete restrict,
  status text not null default 'pending' check (status in ('pending', 'completed', 'cancelled', 'expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  resolved_at timestamptz,
  constraint withdrawal_requests_expiry_after_creation check (expires_at > created_at),
  constraint withdrawal_requests_resolution_consistent check (
    (status = 'pending' and resolved_at is null) or (status <> 'pending' and resolved_at is not null)
  )
);

create unique index if not exists withdrawal_requests_one_pending
  on public.withdrawal_requests (registration_id) where status = 'pending';
create index if not exists withdrawal_requests_registration_idx on public.withdrawal_requests (registration_id);

-- ---------------------------------------------------------------------------
-- 2. Decisions. One row per member per request, so a second decision cannot be recorded.
-- ---------------------------------------------------------------------------
create table if not exists public.withdrawal_decisions (
  request_id uuid not null references public.withdrawal_requests (id) on delete restrict,
  player_id uuid not null references public.profiles (id) on delete restrict,
  decision text not null check (decision in ('approve', 'decline')),
  decided_at timestamptz not null default now(),
  constraint withdrawal_decisions_pkey primary key (request_id, player_id)
);

alter table public.withdrawal_requests enable row level security;
alter table public.withdrawal_decisions enable row level security;
revoke all on public.withdrawal_requests from public, anon, authenticated;
revoke all on public.withdrawal_decisions from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Guards. A request's identity is fixed and it resolves once. Decisions are append-only.
-- ---------------------------------------------------------------------------
create or replace function public.guard_withdrawal_requests()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'WITHDRAWAL_REQUESTS_ARE_PERMANENT';
  end if;
  if old.status <> 'pending' then
    raise exception 'WITHDRAWAL_REQUEST_FINAL';
  end if;
  if new.registration_id is distinct from old.registration_id
     or new.tournament_id is distinct from old.tournament_id
     or new.team_id is distinct from old.team_id
     or new.requested_by is distinct from old.requested_by
     or new.created_at is distinct from old.created_at
     or new.expires_at is distinct from old.expires_at then
    raise exception 'WITHDRAWAL_REQUEST_IMMUTABLE';
  end if;
  -- A pending request may move only to a resolved state, and only with its resolution time recorded.
  if new.status = 'pending' or new.resolved_at is null then
    raise exception 'WITHDRAWAL_REQUEST_FINAL';
  end if;
  return new;
end;
$$;

drop trigger if exists withdrawal_requests_guard on public.withdrawal_requests;
create trigger withdrawal_requests_guard
  before update or delete on public.withdrawal_requests
  for each row execute function public.guard_withdrawal_requests();

drop trigger if exists withdrawal_requests_no_truncate on public.withdrawal_requests;
create trigger withdrawal_requests_no_truncate
  before truncate on public.withdrawal_requests
  for each statement execute function public.guard_registration_append_only();

drop trigger if exists withdrawal_decisions_append_only on public.withdrawal_decisions;
create trigger withdrawal_decisions_append_only
  before update or delete on public.withdrawal_decisions
  for each row execute function public.guard_registration_append_only();

drop trigger if exists withdrawal_decisions_no_truncate on public.withdrawal_decisions;
create trigger withdrawal_decisions_no_truncate
  before truncate on public.withdrawal_decisions
  for each statement execute function public.guard_registration_append_only();

revoke all on function public.guard_withdrawal_requests() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. request_squad_withdrawal: the leader raises a request for a squad entry.
-- ---------------------------------------------------------------------------
create or replace function public.request_squad_withdrawal(p_registration_id uuid)
returns uuid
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
  v_now timestamptz;
  v_request uuid;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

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
  -- Only the squad's leader may raise a request. Anyone else learns nothing about the entry.
  if v_reg.format <> 'squad' or not v_team_found or v_team.leader_id <> v_user then
    raise exception 'REGISTRATION_NOT_FOUND';
  end if;

  select p.account_status into v_account_status from public.profiles p where p.id = v_user for update;
  if v_account_status is distinct from 'active' then
    raise exception 'ACCOUNT_NOT_ACTIVE';
  end if;

  if v_reg.status = 'withdrawn' then
    raise exception 'ALREADY_WITHDRAWN';
  end if;
  if v_reg.status <> 'submitted' then
    raise exception 'REGISTRATION_NOT_AVAILABLE';
  end if;

  v_now := clock_timestamp();
  if v_tournament.status <> 'upcoming'
     or v_tournament.registration_deadline is null
     or v_now >= v_tournament.registration_deadline then
    raise exception 'WITHDRAWAL_CLOSED';
  end if;

  -- Close any expired request for this entry before deciding whether one is still open.
  update public.withdrawal_requests w
     set status = 'expired', resolved_at = v_now
   where w.registration_id = p_registration_id and w.status = 'pending' and w.expires_at <= v_now;

  if exists (
    select 1 from public.withdrawal_requests w
     where w.registration_id = p_registration_id and w.status = 'pending'
  ) then
    raise exception 'WITHDRAWAL_REQUEST_PENDING';
  end if;

  insert into public.withdrawal_requests (
    registration_id, tournament_id, team_id, requested_by, status, created_at, expires_at
  ) values (
    p_registration_id, v_reg.tournament_id, v_reg.team_id, v_user, 'pending', v_now,
    least(v_now + interval '72 hours', v_tournament.registration_deadline)
  ) returning id into v_request;

  return v_request;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. respond_to_withdrawal_request: a registered member approves or declines. Returns the outcome.
--    'pending' (waiting for others), 'completed' (fourth approval: entry withdrawn), 'cancelled' (decline).
-- ---------------------------------------------------------------------------
create or replace function public.respond_to_withdrawal_request(p_request_id uuid, p_approve boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_registration_id uuid;
  v_tournament public.tournaments%rowtype;
  v_reg public.registrations%rowtype;
  v_req public.withdrawal_requests%rowtype;
  v_account_status text;
  v_now timestamptz;
  v_required integer;
  v_approvals integer;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if p_approve is null then
    raise exception 'WITHDRAWAL_DECISION_REQUIRED';
  end if;

  select w.registration_id into v_registration_id from public.withdrawal_requests w where w.id = p_request_id;
  if not found then
    raise exception 'WITHDRAWAL_REQUEST_NOT_FOUND';
  end if;

  select * into v_tournament from public.tournaments t
   where t.id = (select r.tournament_id from public.registrations r where r.id = v_registration_id)
   for update;
  select * into v_reg from public.registrations r where r.id = v_registration_id for update;
  select * into v_req from public.withdrawal_requests w where w.id = p_request_id for update;
  if not found then
    raise exception 'WITHDRAWAL_REQUEST_NOT_FOUND';
  end if;

  -- Only a registered member of this squad, who is still on the team, may decide. Others get the same answer as a missing request.
  if not exists (
    select 1 from public.registration_members m
     where m.registration_id = v_reg.id and m.player_id = v_user
  ) or not exists (
    select 1 from public.team_members tm
     where tm.team_id = v_reg.team_id and tm.user_id = v_user
  ) then
    raise exception 'WITHDRAWAL_REQUEST_NOT_FOUND';
  end if;

  select p.account_status into v_account_status from public.profiles p where p.id = v_user for update;
  if v_account_status is distinct from 'active' then
    raise exception 'ACCOUNT_NOT_ACTIVE';
  end if;

  v_now := clock_timestamp();
  if v_req.status <> 'pending' then
    raise exception 'WITHDRAWAL_REQUEST_CLOSED';
  end if;
  if exists (
    select 1 from public.withdrawal_decisions d
     where d.request_id = p_request_id and d.player_id = v_user
  ) then
    raise exception 'WITHDRAWAL_ALREADY_DECIDED';
  end if;
  if v_req.expires_at <= v_now then
    raise exception 'WITHDRAWAL_REQUEST_EXPIRED';
  end if;
  if v_reg.status = 'withdrawn' then
    raise exception 'ALREADY_WITHDRAWN';
  end if;
  if v_reg.status <> 'submitted' then
    raise exception 'REGISTRATION_NOT_AVAILABLE';
  end if;
  if v_tournament.status <> 'upcoming'
     or v_tournament.registration_deadline is null
     or v_now >= v_tournament.registration_deadline then
    raise exception 'WITHDRAWAL_CLOSED';
  end if;

  insert into public.withdrawal_decisions (request_id, player_id, decision, decided_at)
  values (p_request_id, v_user, case when p_approve then 'approve' else 'decline' end, v_now);

  if not p_approve then
    update public.withdrawal_requests set status = 'cancelled', resolved_at = v_now where id = p_request_id;
    return 'cancelled';
  end if;

  -- Every registered member must approve. The count is taken under the request lock, so two final approvals
  -- cannot both see three. Exactly one of them completes the withdrawal.
  select count(*) into v_required from public.registration_members m where m.registration_id = v_reg.id;
  select count(*) into v_approvals from public.withdrawal_decisions d
   where d.request_id = p_request_id and d.decision = 'approve';
  if v_approvals < v_required then
    return 'pending';
  end if;

  update public.withdrawal_requests set status = 'completed', resolved_at = v_now where id = p_request_id;
  update public.registrations set status = 'withdrawn' where id = v_reg.id;
  insert into public.registration_events (registration_id, tournament_id, event_type, actor_id)
  values (v_reg.id, v_reg.tournament_id, 'withdrawn', v_user);
  return 'completed';
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. list_my_withdrawal_requests: requests for entries the caller is registered in. Member-only.
--    Decisions are shown by Player ID, to members only. No account ids and no UIDs.
-- ---------------------------------------------------------------------------
create or replace function public.list_my_withdrawal_requests()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'request_id', w.id,
      'registration_id', w.registration_id,
      'tournament_id', w.tournament_id,
      'team_id', w.team_id,
      'team_name', r.team_name_snapshot,
      'tournament_title', tn.title,
      'status', w.status,
      'created_at', w.created_at,
      'expires_at', w.expires_at,
      'is_leader', t.leader_id = auth.uid(),
      'can_respond', w.status = 'pending'
        and w.expires_at > clock_timestamp()
        and tn.status = 'upcoming'
        and clock_timestamp() < tn.registration_deadline
        and not exists (
          select 1 from public.withdrawal_decisions d where d.request_id = w.id and d.player_id = auth.uid()
        ),
      'decisions', (
        select coalesce(jsonb_agg(
          jsonb_build_object('public_id', m.public_id_snapshot, 'decision', d.decision)
          order by m.public_id_snapshot
        ), '[]'::jsonb)
          from public.registration_members m
          left join public.withdrawal_decisions d on d.request_id = w.id and d.player_id = m.player_id
         where m.registration_id = w.registration_id
      )
    )
    order by w.created_at desc
  ), '[]'::jsonb)
  from public.withdrawal_requests w
  join public.registrations r on r.id = w.registration_id
  join public.tournaments tn on tn.id = w.tournament_id
  join public.teams t on t.id = w.team_id
  where exists (
    select 1 from public.registration_members m
     where m.registration_id = w.registration_id and m.player_id = auth.uid()
  );
$$;

-- ---------------------------------------------------------------------------
-- 7. Replace two functions: squad entries are no longer withdrawn directly, and the read says so.
-- ---------------------------------------------------------------------------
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
      'tournament_id', r.tournament_id,
      'format', r.format,
      'status', r.status,
      'created_at', r.created_at,
      'tournament_title', tn.title,
      'registration_deadline', tn.registration_deadline,
      'team_id', r.team_id,
      'team_name', r.team_name_snapshot,
      'can_withdraw', coalesce(
        r.status <> 'withdrawn'
        and tn.status = 'upcoming'
        and clock_timestamp() < tn.registration_deadline
        and (
          (r.format = 'solo' and r.player_id = auth.uid())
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

  -- Round 14: squad withdrawal needs explicit approval from all four members (see request_squad_withdrawal).
  -- A squad leader cannot withdraw a squad entry directly, through this RPC or any other.
  if v_reg.format = 'squad' then
    raise exception 'SQUAD_WITHDRAWAL_REQUIRES_CONSENT';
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
-- 8. Grants. Client roles may execute the three RPCs only. Nothing else is granted.
-- ---------------------------------------------------------------------------
revoke all on function public.request_squad_withdrawal(uuid) from public, anon, service_role;
revoke all on function public.respond_to_withdrawal_request(uuid, boolean) from public, anon, service_role;
revoke all on function public.list_my_withdrawal_requests() from public, anon, service_role;
grant execute on function public.request_squad_withdrawal(uuid) to authenticated;
grant execute on function public.respond_to_withdrawal_request(uuid, boolean) to authenticated;
grant execute on function public.list_my_withdrawal_requests() to authenticated;

commit;
