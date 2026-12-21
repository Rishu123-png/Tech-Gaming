-- TECH GAMER — Round 13: registration read identity.
-- Forward-only. Depends on 20261218101000. Replaces one read function; no table data is changed.
-- Adds stable identifiers to get_my_registrations(): tournament_id and team_id. The squad name snapshot
-- stays in the output for display; the UI matches squads by team_id, never by name.
-- Rollback: R_F_20261218101200_registration_read_identity.sql restores the 20261218101000 definition exactly.
-- Ownership/ACL: CREATE OR REPLACE keeps the owner and EXECUTE grant (authenticated only).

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

commit;
