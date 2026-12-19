-- TECH GAMER — functions, triggers and account workflows (Milestone 3, Stage A/C).
--
-- Every SECURITY DEFINER function pins `search_path = ''` and fully qualifies
-- object names, so it cannot be redirected by a caller-controlled schema.
-- Functions that act on "the current player" read `auth.uid()`; none accept a
-- user id from the client, except the internal `apply_onboarding`, which is
-- not granted to any client role.

-- ---------------------------------------------------------------------------
-- Generic updated_at maintenance
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger tournaments_touch_updated_at before update on public.tournaments
  for each row execute function public.touch_updated_at();
create trigger teams_touch_updated_at before update on public.teams
  for each row execute function public.touch_updated_at();
create trigger registrations_touch_updated_at before update on public.registrations
  for each row execute function public.touch_updated_at();
create trigger matches_touch_updated_at before update on public.matches
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Permanent Player ID generation: TG-XXXXXX (six random decimal digits).
-- Uniqueness is guaranteed by profiles_public_id_key; this function only
-- proposes candidates and skips ones already in use.
-- ---------------------------------------------------------------------------
create or replace function public.generate_public_player_id()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_candidate text;
  v_attempt integer := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    -- 32 random bits from gen_random_uuid(), reduced to six digits.
    v_candidate := 'TG-' || lpad(
      (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint % 1000000)::text,
      6,
      '0'
    );
    exit when not exists (select 1 from public.profiles p where p.public_id = v_candidate);
    if v_attempt >= 50 then
      raise exception 'PLAYER_ID_SPACE_EXHAUSTED';
    end if;
  end loop;
  return v_candidate;
end;
$$;

-- ---------------------------------------------------------------------------
-- Session helpers used by RLS policies and functions.
-- ---------------------------------------------------------------------------
create or replace function public.current_player_is_verified()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users u
    where u.id = auth.uid()
      and u.email_confirmed_at is not null
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and p.account_status = 'active'
  );
$$;

-- ---------------------------------------------------------------------------
-- Onboarding: the single place where Terms/Privacy acceptance and age rules are enforced.
-- Called from the signup trigger (email/password metadata) or from
-- complete_my_onboarding (e.g. Google sign-in). Not executable by client roles.
--
-- Draft eligibility rules (owner to confirm before launch):
--   * minimum age 13 — younger users cannot create an account;
--   * under 18 — guardian consent must be confirmed.
-- ---------------------------------------------------------------------------
create or replace function public.apply_onboarding(
  p_user_id uuid,
  p_player_name text,
  p_date_of_birth date,
  p_terms_version text,
  p_privacy_version text,
  p_guardian_consent boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_age integer;
  v_profile public.profiles%rowtype;
  v_guardian boolean := coalesce(p_guardian_consent, false);
begin
  if p_player_name is null
     or p_player_name <> btrim(p_player_name)
     or p_player_name !~ '^[A-Za-z0-9](?:[A-Za-z0-9 ._-]{0,30}[A-Za-z0-9])?$' then
    raise exception 'INVALID_PLAYER_NAME';
  end if;

  if p_date_of_birth is null
     or p_date_of_birth > current_date
     or p_date_of_birth < date '1900-01-01' then
    raise exception 'INVALID_DATE_OF_BIRTH';
  end if;

  v_age := extract(year from age(current_date, p_date_of_birth))::integer;
  if v_age < 13 then
    raise exception 'AGE_NOT_ELIGIBLE';
  end if;

  if not exists (
    select 1 from public.legal_document_versions d
    where d.document_type = 'terms' and d.version = p_terms_version and d.is_current
  ) then
    raise exception 'TERMS_VERSION_NOT_CURRENT';
  end if;

  if not exists (
    select 1 from public.legal_document_versions d
    where d.document_type = 'privacy' and d.version = p_privacy_version and d.is_current
  ) then
    raise exception 'PRIVACY_VERSION_NOT_CURRENT';
  end if;

  if v_age < 18 and not v_guardian then
    raise exception 'GUARDIAN_CONSENT_REQUIRED';
  end if;

  select * into v_profile from public.profiles p where p.id = p_user_id for update;
  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;
  if v_profile.onboarding_completed_at is not null then
    raise exception 'ONBOARDING_ALREADY_COMPLETE';
  end if;
  if v_profile.account_status <> 'active' then
    raise exception 'ACCOUNT_NOT_ACTIVE';
  end if;

  update public.profiles
     set player_name = p_player_name,
         date_of_birth = p_date_of_birth,
         onboarding_completed_at = now()
   where id = p_user_id;

  insert into public.terms_acceptances (user_id, document_type, document_version, guardian_consent_confirmed)
  values
    (p_user_id, 'terms', p_terms_version, v_guardian),
    (p_user_id, 'privacy', p_privacy_version, v_guardian);
end;
$$;

-- Callable by the signed-in player for their own account only (no user id parameter).
create or replace function public.complete_my_onboarding(
  p_player_name text,
  p_date_of_birth date,
  p_terms_version text,
  p_privacy_version text,
  p_guardian_consent boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  perform public.apply_onboarding(
    auth.uid(), p_player_name, p_date_of_birth, p_terms_version, p_privacy_version, p_guardian_consent
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Account creation: profile + Player ID, and onboarding when the signup carries it.
-- Retries if a generated Player ID collides at insert time.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_attempt integer := 0;
  v_constraint text;
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      insert into public.profiles (id, public_id)
      values (new.id, public.generate_public_player_id());
      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint <> 'profiles_public_id_key' or v_attempt >= 10 then
        raise;
      end if;
      -- Another account took the candidate between generation and insert: draw again.
    end;
  end loop;

  -- Email/password signups supply onboarding data in metadata. The same rules as
  -- complete_my_onboarding apply, and an invalid or missing acceptance aborts the signup.
  if v_meta ? 'tg_terms_version' then
    perform public.apply_onboarding(
      new.id,
      v_meta ->> 'tg_player_name',
      nullif(v_meta ->> 'tg_date_of_birth', '')::date,
      v_meta ->> 'tg_terms_version',
      v_meta ->> 'tg_privacy_version',
      coalesce(nullif(v_meta ->> 'tg_guardian_consent', '')::boolean, false)
    );
  end if;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Profile immutability. Column grants already block client writes to these
-- columns; this trigger rejects them even if a grant is ever widened by mistake.
-- Functions run as the owner, so they are unaffected.
-- ---------------------------------------------------------------------------
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if new.id is distinct from old.id then
      raise exception 'FIELD_NOT_EDITABLE' using detail = 'id';
    end if;
    if new.public_id is distinct from old.public_id then
      raise exception 'FIELD_NOT_EDITABLE' using detail = 'public_id';
    end if;
    if new.role is distinct from old.role then
      raise exception 'FIELD_NOT_EDITABLE' using detail = 'role';
    end if;
    if new.account_status is distinct from old.account_status then
      raise exception 'FIELD_NOT_EDITABLE' using detail = 'account_status';
    end if;
    if new.free_fire_uid is distinct from old.free_fire_uid then
      raise exception 'FIELD_NOT_EDITABLE' using detail = 'free_fire_uid';
    end if;
    if new.date_of_birth is distinct from old.date_of_birth then
      raise exception 'FIELD_NOT_EDITABLE' using detail = 'date_of_birth';
    end if;
    if new.onboarding_completed_at is distinct from old.onboarding_completed_at then
      raise exception 'FIELD_NOT_EDITABLE' using detail = 'onboarding_completed_at';
    end if;
    if new.created_at is distinct from old.created_at then
      raise exception 'FIELD_NOT_EDITABLE' using detail = 'created_at';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_guard_update before update on public.profiles
  for each row execute function public.guard_profile_update();

create or replace function public.guard_profile_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'PROFILE_DELETE_RESTRICTED';
  end if;
  return old;
end;
$$;

create trigger profiles_guard_delete before delete on public.profiles
  for each row execute function public.guard_profile_delete();

-- ---------------------------------------------------------------------------
-- Free Fire UID workflow.
--   1. First UID: the player sets it once (set_my_free_fire_uid).
--   2. Any later change: a pending request (request_free_fire_uid_change).
--   3. Admin review (Milestone 5) moves the request to approved or rejected and
--      applies an approved UID. Clients cannot write to the review fields.
-- ---------------------------------------------------------------------------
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

-- Requests are immutable once they leave "pending", and clients can never edit them.
create or replace function public.guard_uid_change_requests()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if current_user in ('anon', 'authenticated') then
      raise exception 'UID_REVIEW_RESTRICTED';
    end if;
    if old.status <> 'pending' then
      raise exception 'REQUEST_ALREADY_REVIEWED';
    end if;
    if new.user_id is distinct from old.user_id
       or new.requested_uid is distinct from old.requested_uid
       or new.previous_uid is distinct from old.previous_uid then
      raise exception 'UID_REQUEST_IMMUTABLE';
    end if;
    if new.reviewed_by is not null and not exists (
      select 1 from public.profiles p where p.id = new.reviewed_by and p.role = 'admin'
    ) then
      raise exception 'REVIEWER_NOT_ADMIN';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger uid_change_requests_guard
  before update on public.uid_change_requests
  for each row execute function public.guard_uid_change_requests();

-- Terms acceptances are an append-only record.
create or replace function public.guard_terms_acceptances()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'ACCEPTANCE_RECORDS_ARE_APPEND_ONLY';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger terms_acceptances_guard
  before update or delete on public.terms_acceptances
  for each row execute function public.guard_terms_acceptances();
