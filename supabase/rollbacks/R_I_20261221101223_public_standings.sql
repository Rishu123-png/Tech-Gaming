-- Rollback for 20261221101223_public_standings.sql.
-- Removes the standings function. No data is affected: the migration created no tables.
drop function if exists public.get_public_standings(uuid, text);
