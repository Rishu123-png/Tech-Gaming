-- Verbatim definitions of two objects that exist on staging (emmtcryfxdoqrtdksmwy) but are NOT created by any
-- migration in supabase/migrations/. They are applied only by the local test harness, so the admin tests can run.
-- Each object is verified against staging by md5(pg_get_functiondef(...)) / md5(pg_get_triggerdef(...)).
-- Remove this fixture once the objects are created by a migration in the repo.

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

CREATE OR REPLACE FUNCTION public.audit_admin_tournament_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_action text;
  v_details jsonb;
begin
  if v_actor is null or not public.is_admin() then
    raise exception 'ADMIN_REQUIRED' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    v_action := 'tournament.created';
    v_details := jsonb_build_object(
      'slug', new.slug,
      'format', new.format,
      'status', new.status
    );
    insert into public.admin_audit_logs(actor_id, action, target_type, target_id, details)
    values (v_actor, v_action, 'tournament', new.id::text, v_details);
    return new;
  elsif tg_op = 'UPDATE' then
    v_action := 'tournament.updated';
    v_details := jsonb_build_object(
      'changed_fields', (
        select coalesce(jsonb_agg(k order by k), '[]'::jsonb)
        from jsonb_object_keys(to_jsonb(new)) as n(k)
        where to_jsonb(new)->k is distinct from to_jsonb(old)->k
      ),
      'old_status', old.status,
      'new_status', new.status
    );
    insert into public.admin_audit_logs(actor_id, action, target_type, target_id, details)
    values (v_actor, v_action, 'tournament', new.id::text, v_details);
    return new;
  end if;

  raise exception 'UNSUPPORTED_TOURNAMENT_OPERATION' using errcode = '0A000';
end;
$function$;

CREATE TRIGGER audit_admin_tournament_change AFTER INSERT OR UPDATE ON public.tournaments FOR EACH ROW EXECUTE FUNCTION public.audit_admin_tournament_change();

-- Same grants as supabase/migrations/20261221113900_milestone_5_admin_rls_recursion_and_grants.sql. That migration
-- runs before this fixture exists in the harness, so the harness repeats it here after the function is created.
REVOKE ALL ON FUNCTION public.get_admin_dashboard_overview() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_dashboard_overview() TO authenticated;
