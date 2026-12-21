-- TECH GAMER — only PUBLISHED Terms and Privacy versions can be current or accepted.
-- (Milestone 3 correction. Previously apply_onboarding checked is_current only, so a
--  draft placeholder marked current could be accepted.)
--
-- 1. A current version must be published. Drafts can never be current.
-- 2. Published versions are immutable: their identity and text cannot be edited or
--    deleted. Corrections require a new version. Acceptance history is preserved.
-- 3. apply_onboarding accepts only a version that is both current AND published.

-- ---------------------------------------------------------------------------
-- 1. Correct any row that is current but not published (the old draft seed).
-- ---------------------------------------------------------------------------
update public.legal_document_versions
   set is_current = false
 where is_current and status <> 'published';

alter table public.legal_document_versions
  add constraint legal_current_must_be_published
  check (not is_current or status = 'published');

-- ---------------------------------------------------------------------------
-- 2. Published versions are immutable (text, identity and publication time).
--    A published version may only be retired, and un-marked as current.
-- ---------------------------------------------------------------------------
create or replace function public.guard_legal_document_versions()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'published' then
      raise exception 'PUBLISHED_LEGAL_VERSION_IMMUTABLE';
    end if;
    return old;
  end if;

  if old.status = 'published' then
    if new.document_type is distinct from old.document_type
       or new.version is distinct from old.version
       or new.title is distinct from old.title
       or new.published_at is distinct from old.published_at
       or new.status not in ('published', 'retired') then
      raise exception 'PUBLISHED_LEGAL_VERSION_IMMUTABLE';
    end if;
  end if;

  return new;
end;
$$;

create trigger legal_document_versions_guard
  before update or delete on public.legal_document_versions
  for each row execute function public.guard_legal_document_versions();

-- ---------------------------------------------------------------------------
-- 3. apply_onboarding: the version must be current AND published.
--    Everything else is unchanged from 20261218100100 (same signature, grants and
--    search_path). Re-declared here so the corrected rule is in one reviewable place.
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
