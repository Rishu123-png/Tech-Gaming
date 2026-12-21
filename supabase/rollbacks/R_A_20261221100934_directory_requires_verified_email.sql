-- ROLLBACK for Migration A (20261221100934). Restores sync_player_directory and the
-- migration 20261221100925 backfill. Rows the stricter rule removed are re-added.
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

insert into public.player_directory (id, public_id, player_name, free_fire_ign)
select p.id, p.public_id, p.player_name, p.free_fire_ign
  from public.profiles p
 where p.account_status = 'active' and p.onboarding_completed_at is not null
on conflict (id) do update
  set public_id = excluded.public_id,
      player_name = excluded.player_name,
      free_fire_ign = excluded.free_fire_ign,
      updated_at = now();

commit;
