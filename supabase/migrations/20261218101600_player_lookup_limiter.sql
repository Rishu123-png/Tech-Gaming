-- Milestone 4 / Round 21: durable Player ID lookup limiter.
--
-- Why a wrapper: a PL/pgSQL function that raises rolls back its whole call, including any attempt log
-- written inside it. So a refused lookup could never be counted. Here the refusal logic moves into
-- invite_to_squad_core (no client role may call it). The client-facing invite_to_squad wrapper:
--   1. takes a per-account advisory lock, so concurrent calls from one account queue behind each other;
--   2. counts that account's attempts in the last hour and the last 24 hours, using server time;
--   3. calls the core inside a sub-block. A refusal rolls back only that sub-block, not the outer call;
--   4. logs the attempt OUTSIDE the sub-block, so refused attempts are counted;
--   5. returns a status instead of raising, so the log commits.
--
-- Limits (per account, not per IP): 60 attempts per hour and 200 per 24 hours. The invitation quotas
-- (10 per hour, 30 per day, successful invitations) are unchanged and still enforced in the core.
-- Calls that hit the lookup limit are NOT logged, so a blocked account cannot extend its own block.
--
-- Privacy: the log stores the account, the outcome and a timestamp. It never stores the target Player ID.
--
-- Lock impact: CREATE TABLE and one index on a new table. The function rename is metadata only.

create table if not exists public.player_lookup_attempts (
  id bigint generated always as identity primary key,
  actor_id uuid not null references public.profiles (id) on delete cascade,
  outcome text not null check (outcome in ('invited', 'refused')),
  created_at timestamptz not null default clock_timestamp()
);

create index if not exists player_lookup_attempts_actor_time_idx
  on public.player_lookup_attempts (actor_id, created_at);

alter table public.player_lookup_attempts enable row level security;
revoke all on public.player_lookup_attempts from public, anon, authenticated, service_role;

-- Keep the existing body as the internal core. Its ACL moves with it, and clients lose it below.
alter function public.invite_to_squad(uuid, text) rename to invite_to_squad_core;
revoke all on function public.invite_to_squad_core(uuid, text) from public, anon, authenticated, service_role;

create or replace function public.invite_to_squad(p_team_id uuid, p_player_public_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_recent integer;
  v_daily integer;
  v_invitation uuid;
  v_status text;
  v_outcome text;
begin
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  -- Serialise this account's calls. A second request waits here until the first has committed its log row,
  -- so parallel requests cannot all pass the count together.
  perform pg_advisory_xact_lock(hashtextextended('player_lookup:' || v_user::text, 0));

  select count(*) into v_recent from public.player_lookup_attempts a
   where a.actor_id = v_user and a.created_at > clock_timestamp() - interval '1 hour';
  select count(*) into v_daily from public.player_lookup_attempts a
   where a.actor_id = v_user and a.created_at > clock_timestamp() - interval '24 hours';

  -- Same answer whether or not the Player ID exists: the limit is checked before any lookup happens.
  if v_recent >= 60 or v_daily >= 200 then
    return jsonb_build_object('status', 'PLAYER_LOOKUP_RATE_LIMITED');
  end if;

  begin
    v_invitation := public.invite_to_squad_core(p_team_id, p_player_public_id);
    v_status := 'OK';
    v_outcome := 'invited';
  exception when others then
    -- Only this sub-block rolls back. Only the app's fixed uppercase codes leave the database.
    -- Anything else (an unexpected server error) is replaced, so no raw message reaches the client.
    v_status := case when sqlerrm ~ '^[A-Z][A-Z_]*$' then sqlerrm else 'INTERNAL_ERROR' end;
    v_invitation := null;
    v_outcome := 'refused';
  end;

  insert into public.player_lookup_attempts (actor_id, outcome) values (v_user, v_outcome);

  if v_status = 'OK' then
    return jsonb_build_object('status', 'OK', 'invitation_id', v_invitation);
  end if;
  return jsonb_build_object('status', v_status);
end;
$$;

revoke all on function public.invite_to_squad(uuid, text) from public, anon, service_role;
grant execute on function public.invite_to_squad(uuid, text) to authenticated;

-- Retention: removes attempts older than the window. Owner / service maintenance only.
create or replace function public.prune_player_lookup_attempts(p_older_than interval default interval '7 days')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from public.player_lookup_attempts a where a.created_at < clock_timestamp() - p_older_than;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.prune_player_lookup_attempts(interval) from public, anon, authenticated;
grant execute on function public.prune_player_lookup_attempts(interval) to service_role;
