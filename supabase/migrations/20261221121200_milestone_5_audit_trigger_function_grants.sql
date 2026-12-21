-- Milestone 5: no client may execute the audit trigger function.
--
-- audit_admin_tournament_change() is SECURITY DEFINER and only runs as a trigger on public.tournaments.
-- PostgreSQL grants EXECUTE to PUBLIC by default. Staging already has no EXECUTE for anon, authenticated or
-- PUBLIC on this function; this migration records that state in the repository. Firing the trigger does not
-- need EXECUTE for the calling role.
--
-- Recorded on staging as 20261221121200 only when it is applied. The state it sets already holds on staging.

revoke all on function public.audit_admin_tournament_change() from public, anon, authenticated;
