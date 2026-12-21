-- Migration B: UID uniqueness and pending-request guard.
-- Decision D2: one pending request per requested UID (across players).
--
-- PREFLIGHT (must return zero rows before applying; the tables are expected to be empty at launch):
--   select free_fire_uid, count(*) from public.profiles
--    where free_fire_uid is not null group by 1 having count(*) > 1;
--   select requested_uid, count(*) from public.uid_change_requests
--    where status = 'pending' group by 1 having count(*) > 1;
--
-- Lock impact: CREATE UNIQUE INDEX (non-concurrent, transactional, as Supabase migrations
-- require) takes SHARE on the table, blocking writes to profiles / uid_change_requests
-- while the index builds. Both tables are small at launch. Do not apply on a populated
-- table without a maintenance window, or build the indexes CONCURRENTLY outside a transaction.
-- Function replacement takes no table locks.
--
-- Ownership/ACL: CREATE OR REPLACE keeps owner (postgres), SECURITY DEFINER, search_path
-- and the existing EXECUTE grants (authenticated only). The definitions below restate them.

begin;

-- B1. A Free Fire UID belongs to at most one profile. This is the authoritative guard;
--     pre-checks are advisory only.
create unique index if not exists profiles_free_fire_uid_unique
  on public.profiles (free_fire_uid)
  where free_fire_uid is not null;

-- B2. At most one pending request per requested UID (across players). Format is already enforced by
--     uid_change_requests_requested_format (^[0-9]{8,12}$), so no further normalisation is needed.
create unique index if not exists uid_change_requests_one_pending_per_uid
  on public.uid_change_requests (requested_uid)
  where status = 'pending';

-- B3. set_my_free_fire_uid: first-time UID set. Same checks, locks and errors as before.
--     New: a concurrent claim of the same UID is refused by the unique index -> UID_IN_USE.
create or replace function public.set_my_free_fire_uid(p_uid text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_constraint text;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if not public.current_player_is_verified() then
    raise exception 'EMAIL_NOT_VERIFIED';
  end if;
  if p_uid is null or p_uid !~ '^[0-9]{8,12}$' then
    raise exception 'INVALID_UID';
  end if;

  select * into v_profile from public.profiles p where p.id = auth.uid() for update;
  if not found or v_profile.onboarding_completed_at is null then
    raise exception 'ONBOARDING_INCOMPLETE';
  end if;
  if v_profile.account_status <> 'active' then
    raise exception 'ACCOUNT_NOT_ACTIVE';
  end if;
  if v_profile.free_fire_uid is not null then
    raise exception 'UID_ALREADY_SET';
  end if;

  begin
    update public.profiles set free_fire_uid = p_uid where id = auth.uid();
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'profiles_free_fire_uid_unique' then
      raise exception 'UID_IN_USE';
    end if;
    raise;
  end;
end;
$$;

-- B4. request_free_fire_uid_change: same checks and locks, plus:
--     - PENDING_REQUEST_EXISTS for the same player is checked explicitly after the profile lock.
--       The profile row lock serialises same-player requests, so this check is race-free.
--     - UID_IN_USE (advisory fast-fail) when another profile already owns the requested UID.
--       The authoritative check is the approval re-check in B5.
--     - UID_REQUEST_PENDING when another player's pending request already holds the UID
--       (unique index uid_change_requests_one_pending_per_uid).
create or replace function public.request_free_fire_uid_change(p_uid text, p_reason text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_id uuid;
  v_constraint text;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if not public.current_player_is_verified() then
    raise exception 'EMAIL_NOT_VERIFIED';
  end if;
  if p_uid is null or p_uid !~ '^[0-9]{8,12}$' then
    raise exception 'INVALID_UID';
  end if;
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'REASON_TOO_LONG';
  end if;

  select * into v_profile from public.profiles p where p.id = auth.uid() for update;
  if not found or v_profile.onboarding_completed_at is null then
    raise exception 'ONBOARDING_INCOMPLETE';
  end if;
  if v_profile.account_status <> 'active' then
    raise exception 'ACCOUNT_NOT_ACTIVE';
  end if;
  if v_profile.free_fire_uid is null then
    raise exception 'UID_NOT_SET';
  end if;
  if v_profile.free_fire_uid = p_uid then
    raise exception 'UID_UNCHANGED';
  end if;

  if exists (
    select 1 from public.uid_change_requests r
     where r.user_id = auth.uid() and r.status = 'pending'
  ) then
    raise exception 'PENDING_REQUEST_EXISTS';
  end if;

  if exists (
    select 1 from public.profiles p
     where p.free_fire_uid = p_uid and p.id <> auth.uid()
  ) then
    raise exception 'UID_IN_USE';
  end if;

  begin
    insert into public.uid_change_requests (user_id, previous_uid, requested_uid, reason)
    values (auth.uid(), v_profile.free_fire_uid, p_uid, v_reason)
    returning id into v_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'uid_change_requests_one_pending_per_player' then
      raise exception 'PENDING_REQUEST_EXISTS';
    elsif v_constraint = 'uid_change_requests_one_pending_per_uid' then
      raise exception 'UID_REQUEST_PENDING';
    end if;
    raise;
  end;

  return v_id;
end;
$$;

commit;
