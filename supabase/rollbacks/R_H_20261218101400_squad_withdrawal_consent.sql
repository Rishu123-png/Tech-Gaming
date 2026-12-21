-- ROLLBACK for Migration 20261218101400 (four-member consent for squad withdrawal).
--
-- Restores the 20261218101300 bodies of withdraw_registration and the 20261218101200 body of
-- get_my_registrations (byte-identical to those migrations), then drops the withdrawal RPCs and tables.
--
-- REFUSES when any withdrawal request exists. There is no override switch.
-- Run this rollback BEFORE R_G, R_F, R_E and R_D: R_G restores the 20261218101000 withdrawal body.
begin;

do $$
begin
  if exists (select 1 from public.withdrawal_requests) or exists (select 1 from public.withdrawal_decisions) then
    raise exception 'ROLLBACK_REFUSED_DATA_PRESENT: squad withdrawal requests exist';
  end if;
end;
$$;

drop function if exists public.list_my_withdrawal_requests();
drop function if exists public.respond_to_withdrawal_request(uuid, boolean);
drop function if exists public.request_squad_withdrawal(uuid);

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


drop table if exists public.withdrawal_decisions;
drop table if exists public.withdrawal_requests;
drop function if exists public.guard_withdrawal_requests();

commit;
