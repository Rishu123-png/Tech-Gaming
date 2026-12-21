
drop policy if exists profiles_admin_select on public.profiles;
create policy profiles_admin_select on public.profiles
for select to authenticated using ((select public.is_admin()));

drop policy if exists registrations_admin_select on public.registrations;
create policy registrations_admin_select on public.registrations
for select to authenticated using ((select public.is_admin()));

drop policy if exists teams_admin_select on public.teams;
create policy teams_admin_select on public.teams
for select to authenticated using ((select public.is_admin()));

drop policy if exists team_members_admin_select on public.team_members;
create policy team_members_admin_select on public.team_members
for select to authenticated using ((select public.is_admin()));

drop policy if exists tournaments_admin_select on public.tournaments;
create policy tournaments_admin_select on public.tournaments
for select to authenticated using ((select public.is_admin()));
