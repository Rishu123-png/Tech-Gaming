-- TECH GAMER — Security advisor remediation (forward-only; does not edit applied migrations).
--
-- Resolves the Supabase advisor findings reported on the existing schema:
--   * ERROR security_definer_view ........... public.public_player_profiles
--   * WARN  authenticated_security_definer_function_executable (five functions):
--       - public.current_player_is_verified()  -> now SECURITY INVOKER (no definer needed)
--       - public.is_admin()                    -> now SECURITY INVOKER (no definer needed)
--       - public.set_my_free_fire_uid(text)                 \
--       - public.request_free_fire_uid_change(text, text)    > kept SECURITY DEFINER on purpose:
--       - public.complete_my_onboarding(...)                /  they are the only write path for
--                                                             protected columns; each pins search_path,
--                                                             checks auth.uid() and is granted to
--                                                             `authenticated` only (see docs/SECURITY_ADVISOR.md).
--
-- Why the public view changed
--   The view ran as its owner so anonymous visitors could read three safe columns without any
--   table access. A SECURITY INVOKER view would need anon access to `profiles`, and that table
--   has to stay private. Column grants cannot solve it, because `authenticated` reads other
--   players' rows through the same grant. So the public columns move to `player_directory`, a
--   narrow table that a trigger keeps equal to the eligible profiles. The view reads that table.
--
-- Why email verification is mirrored
--   current_player_is_verified() needed auth.users, which only a definer may read. The
--   confirmation timestamp is now copied to profiles.email_verified_at, and kept in sync.
--
-- Nothing here disables or changes an existing event trigger.
-- ---------------------------------------------------------------------------

-- Atomic: the whole file commits or nothing does. If any statement fails, the database is unchanged.
begin;

-- ---------------------------------------------------------------------------
-- 1. Verification mirror on profiles (written only by the auth sync, never by clients).
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists email_verified_at timestamptz;

-- Backfill for rows that already exist.
update public.profiles p
   set email_verified_at = u.email_confirmed_at
  from auth.users u
 where u.id = p.id
   and p.email_verified_at is distinct from u.email_confirmed_at;

-- Clients cannot write this column today: migration 100200 revokes all table privileges and grants UPDATE only on
-- the editable profile columns. These column REVOKEs have no effect while that holds. They record the intent, so a
-- future grant is not widened by mistake. A widened table-level grant is still rejected by the guard trigger below.
revoke update (email_verified_at) on public.profiles from anon, authenticated;
revoke insert (email_verified_at) on public.profiles from anon, authenticated;

-- Defence in depth: the profile guard also rejects client changes to the mirror, so a widened grant
-- still cannot change it. This re-declares guard_profile_update from migration 100100 with one added check.
-- The auth sync below runs as the function owner, so current_user is not anon/authenticated and it passes.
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
    if new.email_verified_at is distinct from old.email_verified_at then
      raise exception 'FIELD_NOT_EDITABLE' using detail = 'email_verified_at';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- A new profile starts with the verification state already on its auth user.
create or replace function public.profiles_fill_email_verified()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select u.email_confirmed_at into new.email_verified_at
    from auth.users u
   where u.id = new.id;
  return new;
end;
$$;

drop trigger if exists profiles_fill_email_verified on public.profiles;
create trigger profiles_fill_email_verified
  before insert on public.profiles
  for each row execute function public.profiles_fill_email_verified();

-- Keep the mirror in step when a confirmation is recorded or revoked.
create or replace function public.sync_profile_email_verified()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
     set email_verified_at = new.email_confirmed_at
   where id = new.id
     and email_verified_at is distinct from new.email_confirmed_at;
  return new;
end;
$$;

drop trigger if exists sync_profile_email_verified on auth.users;
create trigger sync_profile_email_verified
  after insert or update of email_confirmed_at on auth.users
  for each row execute function public.sync_profile_email_verified();

-- ---------------------------------------------------------------------------
-- 2. Helpers become SECURITY INVOKER. They read only the caller's own row,
--    which profiles_select_own already allows.
-- ---------------------------------------------------------------------------
create or replace function public.current_player_is_verified()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.email_verified_at is not null
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security invoker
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
-- 3. Public player directory: a narrow, trigger-maintained table with the only columns
--    anonymous visitors may read. It holds active, onboarded players and nothing else.
-- ---------------------------------------------------------------------------
create table if not exists public.player_directory (
  id uuid primary key references public.profiles (id) on delete cascade,
  public_id text not null unique,
  player_name text,
  free_fire_ign text,
  updated_at timestamptz not null default now()
);

alter table public.player_directory enable row level security;

-- Column-level grant: the auth user id (`id`) and `updated_at` are never readable by clients.
revoke all on public.player_directory from public, anon, authenticated;
grant select (public_id, player_name, free_fire_ign) on public.player_directory to anon, authenticated;

drop policy if exists player_directory_public_read on public.player_directory;
create policy player_directory_public_read on public.player_directory
  for select to anon, authenticated using (true);

create or replace function public.sync_player_directory()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.player_directory where id = old.id;
    return old;
  end if;

  if new.account_status = 'active' and new.onboarding_completed_at is not null then
    insert into public.player_directory (id, public_id, player_name, free_fire_ign, updated_at)
    values (new.id, new.public_id, new.player_name, new.free_fire_ign, now())
    on conflict (id) do update
      set public_id = excluded.public_id,
          player_name = excluded.player_name,
          free_fire_ign = excluded.free_fire_ign,
          updated_at = excluded.updated_at;
  else
    delete from public.player_directory where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_sync_player_directory on public.profiles;
create trigger profiles_sync_player_directory
  after insert or update or delete on public.profiles
  for each row execute function public.sync_player_directory();

-- Backfill the directory from existing profiles.
insert into public.player_directory (id, public_id, player_name, free_fire_ign)
select p.id, p.public_id, p.player_name, p.free_fire_ign
  from public.profiles p
 where p.account_status = 'active' and p.onboarding_completed_at is not null
on conflict (id) do update
  set public_id = excluded.public_id,
      player_name = excluded.player_name,
      free_fire_ign = excluded.free_fire_ign,
      updated_at = now();

-- ---------------------------------------------------------------------------
-- 4. Public view: SECURITY INVOKER, same three columns as before.
-- ---------------------------------------------------------------------------
drop view if exists public.public_player_profiles;
create view public.public_player_profiles
  with (security_invoker = true)
  as
  select d.public_id, d.player_name, d.free_fire_ign
    from public.player_directory d;

comment on view public.public_player_profiles is
  'Anonymous-safe player directory: Player ID, name and IGN only, for active onboarded players. Runs as the caller (security_invoker).';

grant select on public.public_player_profiles to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Explicit EXECUTE grants for the remaining definer RPCs.
--    Each one checks auth.uid() itself. Client roles get EXECUTE only where needed.
-- ---------------------------------------------------------------------------
revoke execute on function public.set_my_free_fire_uid(text) from public, anon;
revoke execute on function public.request_free_fire_uid_change(text, text) from public, anon;
revoke execute on function public.complete_my_onboarding(text, date, text, text, boolean) from public, anon;

grant execute on function public.set_my_free_fire_uid(text) to authenticated;
grant execute on function public.request_free_fire_uid_change(text, text) to authenticated;
grant execute on function public.complete_my_onboarding(text, date, text, text, boolean) to authenticated;

-- The helpers are used by RLS policies and by definer RPCs. Only signed-in users need them.
revoke execute on function public.current_player_is_verified() from public, anon;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.current_player_is_verified() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- Trigger functions are never called through the API. Revoke every client-facing grant.
-- service_role also receives EXECUTE from the default privileges on new functions, so it is revoked here too.
-- Triggers fire without an EXECUTE check, so the sync keeps working.
revoke execute on function public.profiles_fill_email_verified() from public, anon, authenticated, service_role;
revoke execute on function public.sync_profile_email_verified() from public, anon, authenticated, service_role;
revoke execute on function public.sync_player_directory() from public, anon, authenticated, service_role;

commit;
