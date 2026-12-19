-- Migration A: publish to player_directory only when the email is verified.
-- Lock impact: no table lock beyond ROW EXCLUSIVE on player_directory. Backfill is row-level.
-- Ownership/ACL: CREATE OR REPLACE keeps the owner (postgres) and the ACL from migration
-- 20261218100600 (EXECUTE revoked from public, anon, authenticated, service_role).
-- Trigger wiring is unchanged (profiles_sync_player_directory).

begin;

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

  if new.account_status = 'active'
     and new.onboarding_completed_at is not null
     and new.email_verified_at is not null then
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

-- Remove directory rows that the stricter rule no longer allows. Idempotent.
delete from public.player_directory d
 using public.profiles p
 where p.id = d.id
   and not (p.account_status = 'active'
            and p.onboarding_completed_at is not null
            and p.email_verified_at is not null);

-- Add eligible profiles that are missing. Existing rows untouched. Idempotent.
insert into public.player_directory (id, public_id, player_name, free_fire_ign)
select p.id, p.public_id, p.player_name, p.free_fire_ign
  from public.profiles p
 where p.account_status = 'active'
   and p.onboarding_completed_at is not null
   and p.email_verified_at is not null
on conflict (id) do nothing;

commit;
