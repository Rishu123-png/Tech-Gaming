-- TECH GAMER — Row Level Security, column grants and function permissions (Milestone 3, Stage A/B).
--
-- Model
--   * Supabase's default privileges grant broad table access to `anon` and
--     `authenticated`. We revoke all of it, then grant only what each role needs.
--   * RLS is enabled on every table in `public`. Missing policy = no access.
--   * Players never insert, update or delete account-critical rows directly.
--     Writes go through the SECURITY DEFINER functions in the previous migration.
--   * `anon` has no direct access to private tables; public player data is
--     served by the `public_player_profiles` view, which exposes only safe columns.

-- ---------------------------------------------------------------------------
-- Start from zero for client roles.
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

-- Any function created later must not be callable by clients by default.
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Enable RLS everywhere in public.
-- ---------------------------------------------------------------------------
alter table public.legal_document_versions enable row level security;
alter table public.profiles enable row level security;
alter table public.terms_acceptances enable row level security;
alter table public.uid_change_requests enable row level security;
alter table public.tournaments enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.registrations enable row level security;
alter table public.matches enable row level security;
alter table public.match_results enable row level security;

-- ---------------------------------------------------------------------------
-- Public reference data (no personal data).
-- ---------------------------------------------------------------------------
grant select on public.legal_document_versions to anon, authenticated;
create policy legal_versions_read on public.legal_document_versions
  for select to anon, authenticated using (true);

grant select on public.tournaments to anon, authenticated;
create policy tournaments_public_read on public.tournaments
  for select to anon, authenticated using (status <> 'draft');

grant select on public.matches to anon, authenticated;
create policy matches_public_read on public.matches
  for select to anon, authenticated
  using (exists (select 1 from public.tournaments t where t.id = matches.tournament_id and t.status <> 'draft'));

grant select on public.match_results to anon, authenticated;
create policy match_results_public_read on public.match_results
  for select to anon, authenticated
  using (exists (
    select 1 from public.matches m
    join public.tournaments t on t.id = m.tournament_id
    where m.id = match_results.match_id and t.status <> 'draft'
  ));

-- ---------------------------------------------------------------------------
-- Profiles (private). A player reads and edits only their own row.
-- ---------------------------------------------------------------------------
grant select on public.profiles to authenticated;
grant update (player_name, free_fire_ign, instagram_username, kick_username) on public.profiles to authenticated;

create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = auth.uid());

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid() and account_status = 'active' and public.current_player_is_verified())
  with check (id = auth.uid() and account_status = 'active' and public.current_player_is_verified());

-- Public view: explicit safe columns, active and onboarded players only.
-- It runs with the owner's rights on purpose, so it can serve anonymous visitors
-- without granting table access. It must never add private columns.
create view public.public_player_profiles
  with (security_invoker = false)
  as
  select
    p.public_id,
    p.player_name,
    p.free_fire_ign
  from public.profiles p
  where p.account_status = 'active'
    and p.onboarding_completed_at is not null;

comment on view public.public_player_profiles is
  'Public player identity: Player ID, name and IGN only. No UID, date of birth, role, contact or social data.';

grant select on public.public_player_profiles to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Terms acceptances: a player reads their own history. Writes are function-only.
-- ---------------------------------------------------------------------------
grant select on public.terms_acceptances to authenticated;
create policy terms_acceptances_select_own on public.terms_acceptances
  for select to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- UID change requests: a player reads their own requests. Writes are function-only.
-- ---------------------------------------------------------------------------
grant select on public.uid_change_requests to authenticated;
create policy uid_change_requests_select_own on public.uid_change_requests
  for select to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Squads and registrations (foundation): members read their own team and entries.
-- No client writes in Milestone 3.
-- ---------------------------------------------------------------------------
grant select on public.team_members to authenticated;
create policy team_members_select_own on public.team_members
  for select to authenticated
  using (user_id = auth.uid());

grant select on public.teams to authenticated;
create policy teams_select_members on public.teams
  for select to authenticated
  using (exists (
    select 1 from public.team_members tm
    where tm.team_id = teams.id and tm.user_id = auth.uid()
  ));

grant select on public.registrations to authenticated;
create policy registrations_select_own on public.registrations
  for select to authenticated
  using (
    player_id = auth.uid()
    or exists (
      select 1 from public.team_members tm
      where tm.team_id = registrations.team_id and tm.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- Function permissions: explicit allow-list only.
-- ---------------------------------------------------------------------------
grant execute on function public.complete_my_onboarding(text, date, text, text, boolean) to authenticated;
grant execute on function public.set_my_free_fire_uid(text) to authenticated;
grant execute on function public.request_free_fire_uid_change(text, text) to authenticated;
grant execute on function public.current_player_is_verified() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- Internal functions (apply_onboarding, handle_new_user, generate_public_player_id,
-- and all trigger functions) keep execute revoked from client roles.
