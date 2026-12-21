-- Milestone 5, Phase 3: trusted tournament ownership, organiser-scoped RLS, organiser registrations and
-- revenue-attribution foundation. Local candidate only.
--
-- Ownership safety strategy for existing rows:
--   * tournaments.organiser_id is added NULLABLE. No default and no automatic backfill is applied here, because
--     guessing an owner is unsafe. Legacy rows with organiser_id IS NULL are visible only to the Master Admin until
--     the owner assigns them with public.admin_assign_tournament_owner (see docs/M5_ROLES_AND_OWNERSHIP.md).
--   * Every NEW tournament must have an active organiser owner (trigger tournaments_guard_owner). This is enforced
--     for every role, including superuser inserts, so the rule cannot be bypassed by an RLS mistake.

alter table public.tournaments
  add column if not exists organiser_id uuid references public.organisers (id) on delete restrict;

create index if not exists tournaments_organiser_id_idx on public.tournaments (organiser_id);

do $$
declare
  v_unowned integer;
begin
  select count(*) into v_unowned from public.tournaments where organiser_id is null;
  raise notice 'M5 Phase 3: tournaments without an organiser (Master Admin only until assigned): %', v_unowned;
end;
$$;

-- SECURITY DEFINER so the active-organiser lookup is not hidden by organisers RLS (an organiser cannot see
-- other organisers' rows). The function only reads its own NEW/OLD values and public.organisers / public.is_admin().
create or replace function public.guard_tournament_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.organiser_id is null then
      raise exception 'TOURNAMENT_OWNER_REQUIRED' using errcode = '23502';
    end if;
  else
    if old.organiser_id is not null and new.organiser_id is null then
      raise exception 'TOURNAMENT_OWNER_REQUIRED' using errcode = '23502';
    end if;
    if new.organiser_id is distinct from old.organiser_id and not public.is_admin() then
      raise exception 'TOURNAMENT_OWNER_LOCKED' using errcode = '42501';
    end if;
  end if;

  if new.organiser_id is not null
     and (tg_op = 'INSERT' or new.organiser_id is distinct from old.organiser_id)
     and not exists (
       select 1 from public.organisers o where o.id = new.organiser_id and o.status = 'active'
     ) then
    raise exception 'ORGANISER_NOT_ACTIVE' using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists tournaments_guard_owner on public.tournaments;
create trigger tournaments_guard_owner
  before insert or update on public.tournaments
  for each row execute function public.guard_tournament_owner();

-- Organiser-scoped policies. Admin policies from Milestone 5 keep their names where they still apply.
drop policy if exists tournaments_admin_insert on public.tournaments;
drop policy if exists tournaments_insert_owner on public.tournaments;
create policy tournaments_insert_owner on public.tournaments
  for insert to authenticated
  with check (
    (select public.is_admin())
    or organiser_id = (select public.current_organiser_id())
  );

drop policy if exists tournaments_admin_update on public.tournaments;
drop policy if exists tournaments_update_owner on public.tournaments;
create policy tournaments_update_owner on public.tournaments
  for update to authenticated
  using (
    (select public.is_admin())
    or organiser_id = (select public.current_organiser_id())
  )
  with check (
    (select public.is_admin())
    or organiser_id = (select public.current_organiser_id())
  );

drop policy if exists tournaments_organiser_select on public.tournaments;
create policy tournaments_organiser_select on public.tournaments
  for select to authenticated
  using (organiser_id = (select public.current_organiser_id()));

-- Audit: the trigger now accepts an organiser writing a tournament they own. The row records the actor's role.
-- The original Milestone 5 rule (ADMIN_REQUIRED for any other writer) is unchanged.
create or replace function public.audit_admin_tournament_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_is_admin boolean := public.is_admin();
  v_organiser uuid := public.current_organiser_id();
  v_action text;
  v_details jsonb;
begin
  if v_actor is null or not (v_is_admin or (v_organiser is not null and new.organiser_id = v_organiser)) then
    raise exception 'ADMIN_REQUIRED' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    v_action := 'tournament.created';
    v_details := jsonb_build_object(
      'slug', new.slug,
      'format', new.format,
      'status', new.status,
      'organiser_id', new.organiser_id,
      'actor_role', case when v_is_admin then 'master_admin' else 'organiser' end
    );
    insert into public.admin_audit_logs(actor_id, action, target_type, target_id, details)
    values (v_actor, v_action, 'tournament', new.id::text, v_details);
    return new;
  elsif tg_op = 'UPDATE' then
    v_action := 'tournament.updated';
    v_details := jsonb_build_object(
      'changed_fields', (
        select coalesce(jsonb_agg(k order by k), '[]'::jsonb)
        from jsonb_object_keys(to_jsonb(new)) as n(k)
        where to_jsonb(new)->k is distinct from to_jsonb(old)->k
      ),
      'old_status', old.status,
      'new_status', new.status,
      'organiser_id', new.organiser_id,
      'actor_role', case when v_is_admin then 'master_admin' else 'organiser' end
    );
    insert into public.admin_audit_logs(actor_id, action, target_type, target_id, details)
    values (v_actor, v_action, 'tournament', new.id::text, v_details);
    return new;
  end if;

  raise exception 'UNSUPPORTED_TOURNAMENT_OPERATION' using errcode = '0A000';
end;
$function$;

-- Master Admin only: attach an owner to a LEGACY (unowned) tournament. Phase 3 review fix:
--   * refuses a tournament that already has an owner (no silent re-assignment; there is no reassignment path yet),
--   * refuses a missing or non-active organiser identity before any write,
--   * changes only tournaments.organiser_id (registrations, squads, entry fees, results and status are untouched),
--   * writes its own audit row 'tournament.owner_assigned' in addition to the generic audit trigger row.
create or replace function public.admin_assign_tournament_owner(p_tournament_id uuid, p_organiser_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_current uuid;
  v_found boolean;
begin
  if v_actor is null or not public.is_admin() then
    raise exception 'ADMIN_REQUIRED' using errcode = '42501';
  end if;
  if p_tournament_id is null or p_organiser_id is null then
    raise exception 'OWNER_ASSIGNMENT_INCOMPLETE' using errcode = '22023';
  end if;

  select t.organiser_id, true into v_current, v_found
    from public.tournaments t
   where t.id = p_tournament_id
   for update;
  if not found then
    raise exception 'TOURNAMENT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_current is not null then
    raise exception 'TOURNAMENT_ALREADY_OWNED' using errcode = '23505';
  end if;

  if not exists (select 1 from public.organisers o where o.id = p_organiser_id) then
    raise exception 'ORGANISER_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.organisers o where o.id = p_organiser_id and o.status = 'active') then
    raise exception 'ORGANISER_NOT_ACTIVE' using errcode = '23514';
  end if;

  update public.tournaments
     set organiser_id = p_organiser_id
   where id = p_tournament_id;

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (
    v_actor,
    'tournament.owner_assigned',
    'tournament',
    p_tournament_id::text,
    jsonb_build_object('organiser_id', p_organiser_id, 'previous_organiser_id', null, 'source', 'legacy_assignment')
  );
end;
$$;

-- Organiser registrations for ONE tournament the caller owns (or any tournament, for the Master Admin).
-- Returns the fields an organiser needs to run the event: no contact details, no other tournaments.
create or replace function public.list_organiser_registrations(
  p_tournament_id uuid,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  registration_id uuid,
  registration_format text,
  registration_status text,
  registered_at timestamptz,
  public_player_id text,
  player_name text,
  free_fire_ign text,
  free_fire_uid text,
  team_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_tournament_id is null then
    raise exception 'ORGANISER_REQUIRED' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.tournaments t
     where t.id = p_tournament_id
       and (public.is_admin() or t.organiser_id = public.current_organiser_id())
  ) then
    raise exception 'ORGANISER_REQUIRED' using errcode = '42501';
  end if;

  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'INVALID_LIMIT' using errcode = '22023';
  end if;
  if p_offset is null or p_offset < 0 or p_offset > 1000000 then
    raise exception 'INVALID_OFFSET' using errcode = '22023';
  end if;

  return query
  select
    r.id,
    r.format,
    r.status,
    r.created_at,
    coalesce(r.public_player_id_snapshot, p.public_id),
    p.player_name,
    coalesce(r.ign_snapshot, p.free_fire_ign),
    coalesce(r.uid_snapshot, p.free_fire_uid),
    coalesce(tm.name, r.team_name_snapshot)
  from public.registrations r
  left join public.profiles p on p.id = r.player_id
  left join public.teams tm on tm.id = r.team_id
  where r.tournament_id = p_tournament_id
  order by r.created_at desc, r.id desc
  limit p_limit offset p_offset;
end;
$$;

revoke all on function public.list_organiser_registrations(uuid, integer, integer) from public, anon;
grant execute on function public.list_organiser_registrations(uuid, integer, integer) to authenticated;
revoke all on function public.admin_assign_tournament_owner(uuid, uuid) from public, anon;
grant execute on function public.admin_assign_tournament_owner(uuid, uuid) to authenticated;
revoke all on function public.guard_tournament_owner() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Revenue-attribution foundation (NEUTRAL DATA ONLY). No payments, UPI, QR, payouts or collection exist here.
--   * entry_fee: owned by the tournament's organiser identity. Paid by players to the destination decided at M9.
--   * paid_item / sponsorship: TECH GAMER platform revenue (ownership 'platform') unless a separate agreement says
--     otherwise (not defined yet).
--   * player_credit: earned credits, kept apart from paid platform items (ownership 'player_credit').
--   * collection_route is 'pending_m9' for every row. The M9 decision is not made, so no route can be recorded.
-- ---------------------------------------------------------------------------
create table if not exists public.revenue_attributions (
  id uuid primary key default gen_random_uuid(),
  source_kind text not null check (source_kind in ('entry_fee', 'paid_item', 'sponsorship', 'player_credit')),
  ownership text not null check (ownership in ('organiser', 'platform', 'player_credit')),
  organiser_id uuid references public.organisers (id) on delete restrict,
  tournament_id uuid references public.tournaments (id) on delete restrict,
  collection_route text not null default 'pending_m9' check (collection_route = 'pending_m9'),
  created_at timestamptz not null default now(),
  constraint revenue_entry_fee_owner check (
    source_kind <> 'entry_fee'
    or (ownership = 'organiser' and organiser_id is not null and tournament_id is not null)
  ),
  constraint revenue_platform_items check (
    source_kind not in ('paid_item', 'sponsorship')
    or (ownership = 'platform' and organiser_id is null)
  ),
  constraint revenue_player_credit check (
    source_kind <> 'player_credit'
    or (ownership = 'player_credit' and organiser_id is null and tournament_id is null)
  )
);

alter table public.revenue_attributions enable row level security;
revoke all on table public.revenue_attributions from anon, authenticated;
grant select on table public.revenue_attributions to authenticated;

drop policy if exists revenue_attributions_admin_select on public.revenue_attributions;
create policy revenue_attributions_admin_select on public.revenue_attributions
  for select to authenticated
  using ((select public.is_admin()));
