-- Rollback for 20261221101233_player_lookup_limiter.sql.
-- Restores the Milestone 4 name: the core body becomes invite_to_squad again, returning uuid, with client execute.
-- Drops the attempt log. Any recorded attempts are lost, which is acceptable because they are only a rate-limit window.
drop function if exists public.prune_player_lookup_attempts(interval);
drop function if exists public.invite_to_squad(uuid, text);
alter function public.invite_to_squad_core(uuid, text) rename to invite_to_squad;
grant execute on function public.invite_to_squad(uuid, text) to authenticated;
drop table if exists public.player_lookup_attempts;
