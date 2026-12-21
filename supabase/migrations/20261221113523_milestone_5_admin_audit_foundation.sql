
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (length(btrim(action)) between 1 and 100),
  target_type text not null check (length(btrim(target_type)) between 1 and 80),
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_logs_created_at_idx
  on public.admin_audit_logs (created_at desc);
create index if not exists admin_audit_logs_actor_created_idx
  on public.admin_audit_logs (actor_id, created_at desc);
create index if not exists admin_audit_logs_target_idx
  on public.admin_audit_logs (target_type, target_id, created_at desc);

alter table public.admin_audit_logs enable row level security;
alter table public.admin_audit_logs force row level security;

revoke all on table public.admin_audit_logs from anon, authenticated;
grant select on table public.admin_audit_logs to authenticated;

drop policy if exists admin_audit_logs_admin_read on public.admin_audit_logs;
create policy admin_audit_logs_admin_read
  on public.admin_audit_logs
  for select
  to authenticated
  using ((select public.is_admin()));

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

  if p_action is null or length(btrim(p_action)) not between 1 and 100 then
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
