-- Milestone 5: admin dashboard overview RPC.
-- Recorded on staging (emmtcryfxdoqrtdksmwy) as 20261221113933_milestone_5_admin_dashboard_overview.
-- This file reproduces the staging definition verbatim (checked by md5 of pg_get_functiondef).
-- It was previously kept only in tests/db/fixtures/staging-admin-objects.sql. Do not edit; never re-apply on staging.
-- Its anon/PUBLIC execute revoke is applied by 20261221121120 (overview grant check) and is idempotent.

CREATE OR REPLACE FUNCTION public.get_admin_dashboard_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'ADMIN_REQUIRED' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'tournaments', jsonb_build_object(
      'total', (select count(*) from public.tournaments),
      'draft', (select count(*) from public.tournaments where status = 'draft'),
      'upcoming', (select count(*) from public.tournaments where status = 'upcoming'),
      'live', (select count(*) from public.tournaments where status = 'live'),
      'completed', (select count(*) from public.tournaments where status = 'completed'),
      'cancelled', (select count(*) from public.tournaments where status = 'cancelled')
    ),
    'registrations', jsonb_build_object(
      'total', (select count(*) from public.registrations),
      'submitted', (select count(*) from public.registrations where status = 'submitted'),
      'confirmed', (select count(*) from public.registrations where status = 'confirmed'),
      'rejected', (select count(*) from public.registrations where status = 'rejected'),
      'withdrawn', (select count(*) from public.registrations where status = 'withdrawn'),
      'solo', (select count(*) from public.registrations where format = 'solo'),
      'squad', (select count(*) from public.registrations where format = 'squad')
    ),
    'players', jsonb_build_object(
      'total', (select count(*) from public.profiles),
      'active', (select count(*) from public.profiles where account_status = 'active'),
      'suspended', (select count(*) from public.profiles where account_status = 'suspended')
    )
  ) into v_result;

  return v_result;
end;
$function$;
