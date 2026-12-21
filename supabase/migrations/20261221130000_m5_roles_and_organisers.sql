-- Milestone 5, Phase 3: roles and organiser identities (local candidate; not applied to any hosted project).
--
-- profiles.role:
--   'player'    public player account (default)
--   'organiser' organiser created or approved by the Master Admin
--   'admin'     the Master Admin (platform owner). At most one row may hold this role (unique index below).
-- Organiser access is a separate record in public.organisers, which the Master Admin can suspend or remove.
--
-- Role writes are restricted: the guard trigger below refuses any role change unless a SECURITY DEFINER function
-- has set app.role_change_authorised = 'yes' for the current transaction. Those functions are in the next
-- migration (20261221130200). Clients cannot write profiles.role (guard_profile_update, Milestone 3).

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('player', 'organiser', 'admin'));

-- Master Admin exclusivity: at most one profile may hold role = 'admin'.
create unique index if not exists profiles_single_master_admin_key
  on public.profiles ((role))
  where role = 'admin';

create or replace function public.guard_profile_role_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role is distinct from old.role then
    if coalesce(current_setting('app.role_change_authorised', true), '') <> 'yes' then
      raise exception 'ROLE_CHANGE_NOT_AUTHORISED' using errcode = '42501';
    end if;
    if old.role in ('organiser', 'admin') and new.role = 'player'
       and exists (
         select 1 from public.organisers o
          where o.profile_id = old.id and o.status <> 'removed'
       ) then
      raise exception 'ORGANISER_IDENTITY_ACTIVE' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_role_change on public.profiles;
create trigger profiles_guard_role_change
  before update of role on public.profiles
  for each row execute function public.guard_profile_role_change();

-- ---------------------------------------------------------------------------
-- Organiser identities.
-- ---------------------------------------------------------------------------
create table if not exists public.organisers (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references public.profiles (id) on delete restrict,
  display_name text not null check (char_length(btrim(display_name)) between 2 and 60),
  status text not null default 'active' check (status in ('active', 'suspended', 'removed')),
  created_by uuid references public.profiles (id) on delete restrict,
  status_changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger organisers_touch_updated_at
  before update on public.organisers
  for each row execute function public.touch_updated_at();

create or replace function public.guard_organiser_profile()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status <> 'removed'
     and not exists (
       select 1 from public.profiles p
        where p.id = new.profile_id and p.role in ('organiser', 'admin')
     ) then
    raise exception 'ORGANISER_ROLE_REQUIRED' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger organisers_guard_profile
  before insert or update on public.organisers
  for each row execute function public.guard_organiser_profile();

-- The organiser identity that the current session may act through. Null when the session is not an active
-- organiser (no row, suspended, removed, suspended profile, or a role other than organiser/admin).
create or replace function public.current_organiser_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select o.id
    from public.organisers o
    join public.profiles p on p.id = o.profile_id
   where o.profile_id = auth.uid()
     and o.status = 'active'
     and p.account_status = 'active'
     and p.role in ('organiser', 'admin')
$$;

-- Active organisers (display names only, never profile ids) for signed-in players. Not granted to anon.
create or replace function public.list_active_organisers()
returns table (organiser_id uuid, display_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.display_name
    from public.organisers o
   where o.status = 'active'
   order by o.display_name, o.id
$$;

alter table public.organisers enable row level security;
revoke all on table public.organisers from anon, authenticated;
grant select on table public.organisers to authenticated;

drop policy if exists organisers_admin_select on public.organisers;
create policy organisers_admin_select on public.organisers
  for select to authenticated
  using ((select public.is_admin()));

drop policy if exists organisers_own_select on public.organisers;
create policy organisers_own_select on public.organisers
  for select to authenticated
  using (profile_id = (select auth.uid()));

-- Writes happen only through the SECURITY DEFINER functions in 20261221130200 (no insert/update grant).

revoke all on function public.current_organiser_id() from public, anon;
grant execute on function public.current_organiser_id() to authenticated;
revoke all on function public.list_active_organisers() from public, anon;
grant execute on function public.list_active_organisers() to authenticated;
revoke all on function public.guard_profile_role_change() from public, anon, authenticated;
revoke all on function public.guard_organiser_profile() from public, anon, authenticated;
