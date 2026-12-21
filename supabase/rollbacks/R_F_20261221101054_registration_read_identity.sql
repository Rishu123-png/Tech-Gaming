-- ROLLBACK for Migration 20261221101054 (registration read identity).
-- Restores the 20261221101031 definition of get_my_registrations() (no tournament_id or team_id keys).
-- No data is changed. Grants are unchanged by CREATE OR REPLACE.
begin;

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

commit;
