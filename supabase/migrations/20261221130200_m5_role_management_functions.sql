-- Milestone 5, Phase 3: the only functions that change profiles.role. Local candidate only.
--
--  * public.designate_master_admin(profile_id)   OWNER ONLY. EXECUTE is revoked from PUBLIC, anon and
--    authenticated, so only a database owner session (for example the SQL editor as postgres, or a maintenance
--    script with the owner's connection) can run it. It is never called by the app. No secrets live in the repo.
--  * public.admin_create_organiser(profile_id, display_name)   Master Admin only. Approves an active player.
--  * public.admin_set_organiser_status(organiser_id, status)   Master Admin only. Suspends or reinstates.
--  * public.admin_remove_organiser(organiser_id)              Master Admin only. Removes organiser access.
--
-- Every function writes an admin_audit_logs row. The actor is the signed-in Master Admin. The owner's designation has
-- no authenticated actor, so its row has actor_id NULL and details.actor_kind = 'database_owner' (see the constraint).

-- Audit actor (Phase 3 review fix). admin_audit_logs.actor_id must name a real auth user (FK), so it cannot hold a
-- made-up actor. The database owner's SQL-editor designation has no authenticated user, so its row has actor_id NULL
-- and says so explicitly: details.actor_kind = 'database_owner'. Every other audit row still requires an actor.
alter table public.admin_audit_logs alter column actor_id drop not null;
alter table public.admin_audit_logs drop constraint if exists admin_audit_logs_actor_required;
alter table public.admin_audit_logs add constraint admin_audit_logs_actor_required check (
  actor_id is not null
  or (action = 'master_admin.designated' and details ->> 'actor_kind' = 'database_owner')
);

create or replace function public.designate_master_admin(p_profile_id uuid, p_display_name text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_status text;
  v_player_name text;
  v_org uuid;
begin
  if p_profile_id is null then
    raise exception 'PROFILE_REQUIRED' using errcode = '22023';
  end if;

  if exists (select 1 from public.profiles where role = 'admin') then
    raise exception 'MASTER_ADMIN_EXISTS' using errcode = '23505';
  end if;

  select p.role, p.account_status, p.player_name
    into v_role, v_status, v_player_name
    from public.profiles p
   where p.id = p_profile_id
   for update;

  if not found then
    raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_role <> 'player' then
    raise exception 'PROFILE_NOT_ELIGIBLE' using errcode = '22023';
  end if;
  if v_status <> 'active' then
    raise exception 'PROFILE_NOT_ACTIVE' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_profile_id and u.email_confirmed_at is not null) then
    raise exception 'PROFILE_NOT_VERIFIED' using errcode = '22023';
  end if;

  perform set_config('app.role_change_authorised', 'yes', true);
  update public.profiles set role = 'admin' where id = p_profile_id;

  insert into public.organisers (profile_id, display_name, status, created_by)
  values (
    p_profile_id,
    coalesce(nullif(btrim(p_display_name), ''), nullif(btrim(v_player_name), ''), 'Master Admin'),
    'active',
    p_profile_id
  )
  on conflict (profile_id) do update
    set status = 'active', status_changed_at = now(), created_by = excluded.created_by
  returning id into v_org;

  -- The designation runs without an authenticated user (owner session), so there is no actor to record. The row says
  -- so explicitly. The designated profile is the TARGET (target_type/target_id), never the actor.
  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (
    null,
    'master_admin.designated',
    'profile',
    p_profile_id::text,
    jsonb_build_object(
      'actor_kind', 'database_owner',
      'source', 'owner_designation',
      'target_profile_id', p_profile_id,
      'organiser_id', v_org,
      'db_session_user', session_user,
      'db_current_user', current_user,
      'auth_uid_present', auth.uid() is not null
    )
  );

  return v_org;
end;
$$;

create or replace function public.admin_create_organiser(p_profile_id uuid, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_status text;
  v_org uuid;
  v_name text := btrim(coalesce(p_display_name, ''));
begin
  if v_actor is null or not public.is_admin() then
    raise exception 'ADMIN_REQUIRED' using errcode = '42501';
  end if;
  if p_profile_id is null then
    raise exception 'PROFILE_REQUIRED' using errcode = '22023';
  end if;
  if p_profile_id = v_actor then
    raise exception 'SELF_ORGANISER_NOT_ALLOWED' using errcode = '42501';
  end if;

  select p.role, p.account_status into v_role, v_status
    from public.profiles p
   where p.id = p_profile_id
   for update;

  if not found then
    raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_role <> 'player' then
    raise exception 'PROFILE_NOT_ELIGIBLE' using errcode = '22023';
  end if;
  if v_status <> 'active' then
    raise exception 'PROFILE_NOT_ACTIVE' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_profile_id and u.email_confirmed_at is not null) then
    raise exception 'PROFILE_NOT_VERIFIED' using errcode = '22023';
  end if;

  perform set_config('app.role_change_authorised', 'yes', true);
  update public.profiles set role = 'organiser' where id = p_profile_id;

  insert into public.organisers (profile_id, display_name, status, created_by)
  values (p_profile_id, v_name, 'active', v_actor)
  on conflict (profile_id) do update
    set display_name = excluded.display_name,
        status = 'active',
        status_changed_at = now(),
        created_by = excluded.created_by
  returning id into v_org;

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (
    v_actor,
    'organiser.created',
    'organiser',
    v_org::text,
    jsonb_build_object('profile_id', p_profile_id, 'display_name', v_name)
  );

  return v_org;
end;
$$;

create or replace function public.admin_set_organiser_status(p_organiser_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_current text;
begin
  if v_actor is null or not public.is_admin() then
    raise exception 'ADMIN_REQUIRED' using errcode = '42501';
  end if;
  if p_status not in ('active', 'suspended') then
    raise exception 'INVALID_STATUS' using errcode = '22023';
  end if;

  select o.status into v_current from public.organisers o where o.id = p_organiser_id for update;
  if not found then
    raise exception 'ORGANISER_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_current = 'removed' then
    raise exception 'ORGANISER_REMOVED' using errcode = '22023';
  end if;
  if v_current = p_status then
    return;
  end if;

  update public.organisers
     set status = p_status, status_changed_at = now()
   where id = p_organiser_id;

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (
    v_actor,
    case when p_status = 'suspended' then 'organiser.suspended' else 'organiser.reinstated' end,
    'organiser',
    p_organiser_id::text,
    jsonb_build_object('previous_status', v_current, 'new_status', p_status)
  );
end;
$$;

create or replace function public.admin_remove_organiser(p_organiser_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_profile uuid;
  v_role text;
  v_current text;
begin
  if v_actor is null or not public.is_admin() then
    raise exception 'ADMIN_REQUIRED' using errcode = '42501';
  end if;

  select o.profile_id, o.status into v_profile, v_current
    from public.organisers o where o.id = p_organiser_id for update;
  if not found then
    raise exception 'ORGANISER_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_current = 'removed' then
    return;
  end if;

  select p.role into v_role from public.profiles p where p.id = v_profile for update;
  if v_role = 'admin' then
    -- The Master Admin's organiser identity is not removable. Suspension is the only way to pause it.
    raise exception 'MASTER_ADMIN_IDENTITY' using errcode = '42501';
  end if;

  -- Order matters: the organiser row must be 'removed' before the role is lowered (see guard_profile_role_change).
  update public.organisers
     set status = 'removed', status_changed_at = now()
   where id = p_organiser_id;

  perform set_config('app.role_change_authorised', 'yes', true);
  update public.profiles set role = 'player' where id = v_profile and role = 'organiser';

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (
    v_actor,
    'organiser.removed',
    'organiser',
    p_organiser_id::text,
    jsonb_build_object('profile_id', v_profile, 'previous_status', v_current)
  );
end;
$$;

-- service_role is revoked too: Supabase default privileges grant EXECUTE to service_role on new functions, and the
-- service key is used by server code. Only the database owner session may designate (Phase 3 review fix).
revoke all on function public.designate_master_admin(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.admin_create_organiser(uuid, text) from public, anon;
grant execute on function public.admin_create_organiser(uuid, text) to authenticated;
revoke all on function public.admin_set_organiser_status(uuid, text) from public, anon;
grant execute on function public.admin_set_organiser_status(uuid, text) to authenticated;
revoke all on function public.admin_remove_organiser(uuid) from public, anon;
grant execute on function public.admin_remove_organiser(uuid) to authenticated;
