-- Milestone 4 / Round 21: public standings (real data, no sample rows).
--
-- Ranking policy (see docs/LEADERBOARD.md):
--   * Only matches with status 'completed' count. The schema has no per-result verification field, so
--     a completed match is the finalised signal. Scheduled, live and cancelled matches never count.
--   * Only non-draft tournaments are read.
--   * Only registrations in status 'submitted' or 'confirmed' appear. Rejected and withdrawn entries do not.
--   * Points = sum of match_results.points. Tiebreak 1 = wins (placement = 1). Tiebreak 2 = kills.
--   * Equal rank when still tied (competition ranking: 1, 1, 3).
--
-- Privacy: returns only rank, the public name (solo IGN snapshot or squad name snapshot), and counts.
-- It never returns player ids, account ids, UIDs, emails or registration ids.
--
-- Registrations are own-row only under RLS, so this must be SECURITY DEFINER. It is read-only and
-- takes a tournament id and a format; anything else yields an empty array.
--
-- Lock impact: none. Read-only function.

create or replace function public.get_public_standings(p_tournament_id uuid, p_format text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with completed as (
    select mr.registration_id, mr.match_id, mr.placement, mr.kills, mr.points
      from public.match_results mr
      join public.matches m on m.id = mr.match_id
      join public.tournaments t on t.id = m.tournament_id
     where m.tournament_id = p_tournament_id
       and m.status = 'completed'
       and t.status <> 'draft'
  ),
  entries as (
    select case when r.format = 'solo' then r.player_id::text else r.team_id::text end as entity_key,
           case when r.format = 'solo' then r.ign_snapshot else r.team_name_snapshot end as name,
           c.match_id, c.placement, c.kills, c.points
      from completed c
      join public.registrations r on r.id = c.registration_id
     where r.format = p_format
       and p_format in ('solo', 'squad')
       and r.status in ('submitted', 'confirmed')
  ),
  totals as (
    select e.entity_key,
           max(e.name) as name,
           count(distinct e.match_id) as matches,
           count(*) filter (where e.placement = 1) as wins,
           sum(e.kills) as kills,
           sum(e.points) as points
      from entries e
     group by e.entity_key
  ),
  ranked as (
    select t.name, t.matches, t.wins, t.kills, t.points,
           rank() over (order by t.points desc, t.wins desc, t.kills desc) as rnk
      from totals t
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'rank', rk.rnk,
        'name', coalesce(rk.name, ''),
        'matches', rk.matches,
        'wins', rk.wins,
        'kills', rk.kills,
        'points', rk.points
      )
      order by rk.rnk, rk.name
    ),
    '[]'::jsonb
  )
  from ranked rk
$$;

revoke all on function public.get_public_standings(uuid, text) from public;
grant execute on function public.get_public_standings(uuid, text) to anon, authenticated;
