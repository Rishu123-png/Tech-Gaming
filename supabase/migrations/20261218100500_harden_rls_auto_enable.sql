-- TECH GAMER — remove client-role EXECUTE from public.rls_auto_enable() (if it exists).
--
-- Background: the Supabase security advisor reports SECURITY DEFINER functions in the
-- exposed `public` schema that anon/authenticated can EXECUTE, and so can call through
-- /rest/v1/rpc. rls_auto_enable() is NOT defined in this repository. It may exist on a
-- hosted project created outside these migrations. This migration is a no-op when the
-- function is absent.
--
-- What this does NOT do: it does not drop, disable or alter any event trigger. The event
-- trigger keeps running and still enables RLS on new public tables. Only client-role
-- EXECUTE is revoked. (Verified on local PostgreSQL 16 with a simulated function and trigger.)
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end;
$$;
