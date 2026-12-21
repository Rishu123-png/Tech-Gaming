-- Milestone 5 follow-up. Recorded on staging as 20261221121120_milestone_5_admin_rls_recursion_and_grants.
-- Staging applied this file under the name 20261221113900; the repo name now matches the staging version. Only comments changed.
--
-- 1. profiles_admin_select (20261221113611) evaluated public.is_admin(). is_admin() is SECURITY INVOKER (kept that
--    way by 20261221100925) and reads public.profiles, so the policy re-entered itself for every non-owner row and
--    failed with "stack depth limit exceeded" for every signed-in non-admin. The admin registration detail page
--    still needs admins to read a player's profile row through the nested join, so the policy stays. Its check moves
--    to current_user_is_active_admin(): a SECURITY DEFINER helper with an empty search_path that reads profiles
--    without re-entering the policy. is_admin() is unchanged.
--
-- 2. get_admin_dashboard_overview() is SECURITY DEFINER and PostgreSQL grants EXECUTE to PUBLIC by default.
--    Anonymous callers reached the body and failed only there. Revoke the public and anon grants explicitly.
--    The function is created by 20261221113933, which sorts before this file, so the revoke always applies.
--    The guard keeps this file runnable on a database where that migration was skipped.

create or replace function public.current_user_is_active_admin()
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

revoke all on function public.current_user_is_active_admin() from public, anon;
grant execute on function public.current_user_is_active_admin() to authenticated;

drop policy if exists profiles_admin_select on public.profiles;
create policy profiles_admin_select on public.profiles
  for select to authenticated using ((select public.current_user_is_active_admin()));

do $$
begin
  if to_regprocedure('public.get_admin_dashboard_overview()') is not null then
    revoke all on function public.get_admin_dashboard_overview() from public, anon;
    grant execute on function public.get_admin_dashboard_overview() to authenticated;
  end if;
end
$$;

-- 3. record_admin_audit_event accepted any action string from an admin, so an admin could write audit rows
--    that never happened. Restrict it to the one action the application records: the registration export.
create or replace function public.record_admin_audit_event(
  p_action text,
  p_target_type text,
  p_target_id text default null,
  p_details jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_id uuid;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'ADMIN_REQUIRED' using errcode = '42501';
  end if;

  if btrim(coalesce(p_action, '')) <> 'registrations.exported' then
    raise exception 'INVALID_AUDIT_ACTION' using errcode = '22023';
  end if;

  if p_target_type is null or length(btrim(p_target_type)) not between 1 and 80 then
    raise exception 'INVALID_AUDIT_TARGET' using errcode = '22023';
  end if;

  if p_details is null or jsonb_typeof(p_details) <> 'object' then
    raise exception 'INVALID_AUDIT_DETAILS' using errcode = '22023';
  end if;

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), btrim(p_action), btrim(p_target_type), nullif(btrim(p_target_id), ''), p_details)
  returning id into v_id;

  return v_id;
end;
$function$;

revoke all on function public.record_admin_audit_event(text, text, text, jsonb) from public, anon;
grant execute on function public.record_admin_audit_event(text, text, text, jsonb) to authenticated;
