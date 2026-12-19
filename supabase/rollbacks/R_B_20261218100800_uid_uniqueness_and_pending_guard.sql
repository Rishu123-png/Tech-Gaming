-- ROLLBACK for Migration B (20261218100800). Restores the original set/request bodies
-- from 20261218100100 and drops the B indexes. Apply only if B has been applied.
-- Drop the deferred review function first if it was applied.
begin;
drop function if exists public.review_free_fire_uid_change(uuid, boolean);
drop index if exists public.uid_change_requests_one_pending_per_uid;
drop index if exists public.profiles_free_fire_uid_unique;

create or replace function public.set_my_free_fire_uid(p_uid text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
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

  update public.profiles set free_fire_uid = p_uid where id = auth.uid();
end;
$$;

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

  begin
    insert into public.uid_change_requests (user_id, previous_uid, requested_uid, reason)
    values (auth.uid(), v_profile.free_fire_uid, p_uid, v_reason)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'PENDING_REQUEST_EXISTS';
  end;

  return v_id;
end;
$$;

commit;
