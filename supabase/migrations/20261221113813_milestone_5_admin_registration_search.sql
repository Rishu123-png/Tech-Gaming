
create or replace function public.list_admin_registrations(
  p_tournament_id uuid default null,
  p_format text default null,
  p_status text default null,
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  registration_id uuid,
  tournament_id uuid,
  tournament_title text,
  tournament_slug text,
  tournament_status text,
  registration_format text,
  registration_status text,
  registered_at timestamptz,
  public_player_id text,
  player_name text,
  free_fire_ign text,
  free_fire_uid text,
  instagram_username text,
  kick_username text,
  team_id uuid,
  team_name text,
  team_name_snapshot text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'ADMIN_REQUIRED' using errcode = '42501';
  end if;

  if p_format is not null and p_format not in ('solo', 'squad') then
    raise exception 'INVALID_FORMAT' using errcode = '22023';
  end if;

  if p_status is not null and p_status not in ('registered', 'withdrawn') then
    raise exception 'INVALID_STATUS' using errcode = '22023';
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
    r.tournament_id,
    t.title,
    t.slug,
    t.status,
    r.format,
    r.status,
    r.created_at,
    coalesce(r.public_player_id_snapshot, p.public_id),
    p.player_name,
    coalesce(r.ign_snapshot, p.free_fire_ign),
    coalesce(r.uid_snapshot, p.free_fire_uid),
    p.instagram_username,
    p.kick_username,
    r.team_id,
    tm.name,
    r.team_name_snapshot
  from public.registrations r
  join public.tournaments t on t.id = r.tournament_id
  left join public.profiles p on p.id = r.player_id
  left join public.teams tm on tm.id = r.team_id
  where (p_tournament_id is null or r.tournament_id = p_tournament_id)
    and (p_format is null or r.format = p_format)
    and (p_status is null or r.status = p_status)
    and (
      v_search is null
      or coalesce(r.public_player_id_snapshot, p.public_id, '') ilike '%' || v_search || '%'
      or coalesce(p.player_name, '') ilike '%' || v_search || '%'
      or coalesce(r.ign_snapshot, p.free_fire_ign, '') ilike '%' || v_search || '%'
      or coalesce(r.uid_snapshot, p.free_fire_uid, '') ilike '%' || v_search || '%'
      or coalesce(r.team_name_snapshot, tm.name, '') ilike '%' || v_search || '%'
    )
  order by r.created_at desc, r.id desc
  limit p_limit offset p_offset;
end;
$function$;

revoke all on function public.list_admin_registrations(uuid,text,text,text,integer,integer) from public, anon;
grant execute on function public.list_admin_registrations(uuid,text,text,text,integer,integer) to authenticated;
