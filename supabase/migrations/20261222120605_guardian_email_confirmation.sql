-- TECH GAMER — guardian email confirmation for applicants aged 13 to 17.
--
-- A checkbox is NOT evidence of guardian consent. An applicant under 18 can complete onboarding
-- only after a parent or lawful guardian follows the emailed single-use link and confirms.
--
--   1. guardian_consents: one row per applicant, storing the guardian email, a SHA-256 hash of the
--      one-time token (never the token itself), an expiry, and the confirmation time.
--   2. handle_new_user: an applicant aged 13-17 gets a guardian request and NO onboarding at signup.
--      Ages under 13 are still refused by apply_onboarding.
--   3. apply_onboarding: an applicant under 18 needs a CONFIRMED guardian row. The p_guardian_consent
--      flag alone no longer passes the gate.
--   4. confirm_guardian_consent(token): the only way to confirm. Callable by anon, which is needed
--      because the guardian is not signed in. It accepts a token only while it is unexpired and unused.
--
-- Rows are protected by RLS with no policies and revoked table grants. Only security-definer
-- functions read or write them.

-- ---------------------------------------------------------------------------
-- 1. Guardian consent records
-- ---------------------------------------------------------------------------
create table public.guardian_consents (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references public.profiles (id) on delete cascade,
  guardian_email text not null
    check (char_length(guardian_email) between 6 and 254 and guardian_email like '%_@_%.__%'),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  confirmed_at timestamptz,
  -- Resend and correction limits. Each send counts; a live request can be replaced after a cooldown.
  send_count integer not null default 1 check (send_count between 1 and 5),
  last_sent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint guardian_consent_expiry_after_creation check (expires_at > created_at),
  constraint guardian_consent_confirmed_after_creation check (confirmed_at is null or confirmed_at >= created_at)
);

comment on table public.guardian_consents is
  'Guardian email confirmation for applicants aged 13-17. Token is stored only as a SHA-256 hash.';

alter table public.guardian_consents enable row level security;
revoke all on public.guardian_consents from anon, authenticated;

create or replace function public.guard_guardian_consents()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    return old;
  end if;
  if new.profile_id is distinct from old.profile_id
     or new.guardian_email is distinct from old.guardian_email
     or new.token_hash is distinct from old.token_hash
     or new.expires_at is distinct from old.expires_at
     or new.created_at is distinct from old.created_at then
    raise exception 'GUARDIAN_CONSENT_IMMUTABLE';
  end if;
  -- A confirmation, once recorded, cannot be changed or withdrawn by a later update.
  if old.confirmed_at is not null and new.confirmed_at is distinct from old.confirmed_at then
    raise exception 'GUARDIAN_CONSENT_IMMUTABLE';
  end if;
  return new;
end;
$$;

create trigger guardian_consents_guard
  before update on public.guardian_consents
  for each row execute function public.guard_guardian_consents();

-- ---------------------------------------------------------------------------
-- 2. Confirmation by the guardian's emailed link (token in, nothing out)
-- ---------------------------------------------------------------------------
create or replace function public.confirm_guardian_consent(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.guardian_consents%rowtype;
begin
  -- Tokens are 32 random bytes, base64url encoded (43 characters). Anything else is refused.
  if p_token is null or char_length(p_token) not between 40 and 100 then
    raise exception 'GUARDIAN_LINK_INVALID';
  end if;

  select * into v_row
    from public.guardian_consents g
   where g.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
     for update;

  -- One generic error for unknown, expired and already-used links, so a link cannot be probed.
  if not found or v_row.confirmed_at is not null or v_row.expires_at <= now() then
    raise exception 'GUARDIAN_LINK_INVALID';
  end if;

  update public.guardian_consents
     set confirmed_at = now()
   where id = v_row.id;
end;
$$;

revoke all on function public.confirm_guardian_consent(text) from public;
grant execute on function public.confirm_guardian_consent(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Retention: abandoned, unconfirmed requests are removed after they expire.
--    Confirmed records are kept while the account exists and are removed with it (cascade).
--    Scheduled daily in section 7 where pg_cron is available.
-- ---------------------------------------------------------------------------
create or replace function public.prune_guardian_consents(p_older_than interval default interval '30 days')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from public.guardian_consents g
   where g.confirmed_at is null
     and g.expires_at < now() - p_older_than;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.prune_guardian_consents(interval) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. apply_onboarding: under-18 applicants need a confirmed guardian record.
--    Everything else is unchanged from 20261221100858.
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
  v_guardian_confirmed boolean;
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

  -- Only a PUBLISHED, CURRENT version can be accepted. Draft placeholders are refused.
  if not exists (
    select 1 from public.legal_document_versions d
    where d.document_type = 'terms' and d.version = p_terms_version
      and d.is_current and d.status = 'published'
  ) then
    raise exception 'TERMS_VERSION_NOT_CURRENT';
  end if;

  if not exists (
    select 1 from public.legal_document_versions d
    where d.document_type = 'privacy' and d.version = p_privacy_version
      and d.is_current and d.status = 'published'
  ) then
    raise exception 'PRIVACY_VERSION_NOT_CURRENT';
  end if;

  -- The checkbox (p_guardian_consent) is ignored for this gate. Only a guardian's confirmed link counts.
  v_guardian_confirmed := exists (
    select 1 from public.guardian_consents g
     where g.profile_id = p_user_id and g.confirmed_at is not null
  );
  if v_age < 18 and not v_guardian_confirmed then
    raise exception 'GUARDIAN_CONSENT_NOT_CONFIRMED';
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
    (p_user_id, 'terms', p_terms_version, v_age < 18 and v_guardian_confirmed),
    (p_user_id, 'privacy', p_privacy_version, v_age < 18 and v_guardian_confirmed);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. handle_new_user: applicants aged 13-17 at signup get a guardian request, not onboarding.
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
  v_dob date;
  v_age integer;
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

  if v_meta ? 'tg_terms_version' then
    v_dob := nullif(v_meta ->> 'tg_date_of_birth', '')::date;
    v_age := case when v_dob is not null and v_dob <= current_date
                  then extract(year from age(current_date, v_dob))::integer end;

    if v_age between 13 and 17 then
      -- Under 18: no onboarding at signup. The guardian must confirm the emailed link first.
      -- The guardian email and token hash are required. Without them the signup aborts.
      if coalesce(v_meta ->> 'tg_guardian_email', '') = '' or coalesce(v_meta ->> 'tg_guardian_token_hash', '') = '' then
        raise exception 'GUARDIAN_CONSENT_REQUIRED';
      end if;
      insert into public.guardian_consents (profile_id, guardian_email, token_hash, expires_at)
      values (new.id, v_meta ->> 'tg_guardian_email', v_meta ->> 'tg_guardian_token_hash', now() + interval '7 days');
    else
      -- Adults, and ages under 13 (refused by apply_onboarding). Same rules as complete_my_onboarding.
      perform public.apply_onboarding(
        new.id,
        v_meta ->> 'tg_player_name',
        v_dob,
        v_meta ->> 'tg_terms_version',
        v_meta ->> 'tg_privacy_version',
        false
      );
    end if;
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Guardian request for an EXISTING applicant (Google sign-up, or any applicant who reaches
--    onboarding without a guardian request). Signed-in only, for the caller's own profile.
--    The app emails the guardian first and passes only the token hash here.
-- ---------------------------------------------------------------------------
create or replace function public.my_guardian_consent_status()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.guardian_consents%rowtype;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  select * into v_row from public.guardian_consents g where g.profile_id = auth.uid();
  if not found then
    return 'none';
  end if;
  if v_row.confirmed_at is not null then
    return 'confirmed';
  end if;
  if v_row.expires_at > now() then
    return 'pending';
  end if;
  return 'none';
end;
$$;

create or replace function public.request_guardian_consent(
  p_date_of_birth date,
  p_guardian_email text,
  p_token_hash text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_age integer;
  v_existing public.guardian_consents%rowtype;
  v_applicant_email text;
  v_send_count integer := 1;
  c_max_sends constant integer := 5;
  c_cooldown constant interval := interval '10 minutes';
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  select * into v_profile from public.profiles p where p.id = v_uid for update;
  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;
  if v_profile.onboarding_completed_at is not null then
    raise exception 'ONBOARDING_ALREADY_COMPLETE';
  end if;
  if v_profile.account_status <> 'active' then
    raise exception 'ACCOUNT_NOT_ACTIVE';
  end if;

  if p_date_of_birth is null or p_date_of_birth > current_date or p_date_of_birth < date '1900-01-01' then
    raise exception 'INVALID_DATE_OF_BIRTH';
  end if;
  v_age := extract(year from age(current_date, p_date_of_birth))::integer;
  if v_age < 13 then
    raise exception 'AGE_NOT_ELIGIBLE';
  end if;
  if v_age >= 18 then
    raise exception 'GUARDIAN_NOT_REQUIRED';
  end if;

  -- The guardian must be someone else. Compare with the account's own address.
  select lower(u.email) into v_applicant_email from auth.users u where u.id = v_uid;
  if lower(btrim(p_guardian_email)) = v_applicant_email then
    raise exception 'GUARDIAN_EMAIL_IS_APPLICANT';
  end if;

  select * into v_existing from public.guardian_consents g where g.profile_id = v_uid;
  if found then
    if v_existing.confirmed_at is not null then
      raise exception 'GUARDIAN_ALREADY_CONFIRMED';
    end if;
    if v_existing.expires_at > now() then
      -- A live request can be corrected or resent, but only after a cooldown and within a send limit.
      -- Replacing it invalidates the earlier link, so only the newest email works.
      if v_existing.send_count >= c_max_sends then
        raise exception 'GUARDIAN_SEND_LIMIT';
      end if;
      if v_existing.last_sent_at > now() - c_cooldown then
        raise exception 'GUARDIAN_RESEND_TOO_SOON';
      end if;
      v_send_count := v_existing.send_count + 1;
    end if;
    -- Expired requests start again from one send.
    delete from public.guardian_consents g where g.id = v_existing.id;
  end if;

  insert into public.guardian_consents (profile_id, guardian_email, token_hash, expires_at, send_count, last_sent_at)
  values (v_uid, lower(btrim(p_guardian_email)), p_token_hash, now() + interval '7 days', v_send_count, now());
end;
$$;

-- What the applicant may see about their own request: a masked address and when they can resend. Never the token.
create or replace function public.my_guardian_request_info()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.guardian_consents%rowtype;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;
  select * into v_row from public.guardian_consents g where g.profile_id = auth.uid();
  if not found or (v_row.confirmed_at is null and v_row.expires_at <= now()) then
    return jsonb_build_object('status', 'none');
  end if;
  if v_row.confirmed_at is not null then
    return jsonb_build_object('status', 'confirmed');
  end if;
  return jsonb_build_object(
    'status', 'pending',
    'masked_email', left(split_part(v_row.guardian_email, '@', 1), 1) || '***@' || split_part(v_row.guardian_email, '@', 2),
    'send_count', v_row.send_count,
    'max_sends', 5,
    'resend_available_at', v_row.last_sent_at + interval '10 minutes',
    'expires_at', v_row.expires_at
  );
end;
$$;

revoke all on function public.my_guardian_consent_status() from public, anon;
grant execute on function public.my_guardian_consent_status() to authenticated;
revoke all on function public.my_guardian_request_info() from public, anon;
grant execute on function public.my_guardian_request_info() to authenticated;
revoke all on function public.request_guardian_consent(date, text, text) from public, anon;
grant execute on function public.request_guardian_consent(date, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Scheduled cleanup. Runs prune_guardian_consents daily, as the database owner.
--    Removes only UNCONFIRMED requests that expired more than 30 days ago. Confirmed records are never removed here.
--    Needs the pg_cron extension (available on Supabase). Where it is not available, nothing is scheduled and
--    the job must be added by the owner; see docs/release/RELEASE-READINESS.md.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_cron';
    execute $cmd$
      select cron.schedule(
        'tech-gamer-guardian-prune',
        '17 3 * * *',
        'select public.prune_guardian_consents(interval ''30 days'')'
      )
    $cmd$;
  else
    raise notice 'pg_cron is not available: guardian cleanup is not scheduled';
  end if;
end;
$$;
