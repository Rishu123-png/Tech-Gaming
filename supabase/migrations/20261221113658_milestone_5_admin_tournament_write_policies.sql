
grant insert, update on table public.tournaments to authenticated;

drop policy if exists tournaments_admin_insert on public.tournaments;
create policy tournaments_admin_insert on public.tournaments
for insert to authenticated
with check ((select public.is_admin()));

drop policy if exists tournaments_admin_update on public.tournaments;
create policy tournaments_admin_update on public.tournaments
for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

revoke delete, truncate, references, trigger on table public.tournaments from authenticated;
