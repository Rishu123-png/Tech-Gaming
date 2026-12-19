-- EMERGENCY ROLLBACK for migration 20261218100600_security_advisor_remediation.sql
--
-- NOT A MIGRATION. This file is in docs/sql on purpose, so it cannot run automatically.
-- Run it by hand only after owner approval, once, as one script, after a backup.
--
-- Effect: restores the pre-migration-7 state exactly (checked by tests/db/migration-7-rollout.test.ts).
--   * public_player_profiles goes back to the SECURITY DEFINER view (reintroduces the ERROR advisor finding).
--   * current_player_is_verified() and is_admin() go back to SECURITY DEFINER.
--   * profile guard goes back to the migration 100100 version.
--   * player_directory and profiles.email_verified_at are removed, with their triggers and functions.
-- Data loss: none of the source data. player_directory is derived from profiles, and email_verified_at
-- is a copy of auth.users.email_confirmed_at. Both can be rebuilt by re-applying migration 7.
--
-- Do NOT drop on_auth_user_created, any event trigger, or rls_auto_enable(). They are not touched.

begin;

-- 1. Restore the profile guard from migration 100100 (before the email_verified_at column is dropped).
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

-- 2. Restore the two helpers to SECURITY DEFINER, exactly as migration 100100 defined them.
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

grant execute on function public.current_player_is_verified() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- 3. Restore the owner-rights public view, exactly as migration 100200 defined it.
drop view if exists public.public_player_profiles;
create view public.public_player_profiles
  with (security_invoker = false)
  as
  select
    p.public_id,
    p.player_name,
    p.free_fire_ign
  from public.profiles p
  where p.account_status = 'active'
    and p.onboarding_completed_at is not null;

comment on view public.public_player_profiles is
  'Public player identity: Player ID, name and IGN only. No UID, date of birth, role, contact or social data.';

grant select on public.public_player_profiles to anon, authenticated;

-- 4. Remove the migration 7 triggers and functions.
drop trigger if exists profiles_sync_player_directory on public.profiles;
drop function if exists public.sync_player_directory();
drop trigger if exists sync_profile_email_verified on auth.users;
drop function if exists public.sync_profile_email_verified();
drop trigger if exists profiles_fill_email_verified on public.profiles;
drop function if exists public.profiles_fill_email_verified();

-- 5. Remove the directory table (derived data) and the verification mirror (copy of auth.users data).
drop table if exists public.player_directory;
alter table public.profiles drop column if exists email_verified_at;

commit;
