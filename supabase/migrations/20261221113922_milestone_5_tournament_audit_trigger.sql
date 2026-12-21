-- Milestone 5: tournament audit trigger.
-- Recorded on staging (emmtcryfxdoqrtdksmwy) as 20261221113922_milestone_5_tournament_audit_trigger.
-- This file reproduces the staging definitions verbatim (checked by md5 of pg_get_functiondef / pg_get_triggerdef).
-- It was previously kept only in tests/db/fixtures/staging-admin-objects.sql. Do not edit; never re-apply on staging.
-- Execute privileges on the trigger function are revoked in 20261221121200.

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
