-- LOCAL TEST FIXTURE. Read-only. Produces one text row per relevant catalog fact, in a stable order,
-- so two databases can be compared exactly (triggers, function definitions and modes, view definition,
-- grants on tables, columns and functions, RLS flags and policies).
select 'trigger ' || c.relname || ' ' || t.tgname as fact
  from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
 where not t.tgisinternal and n.nspname in ('auth', 'public')
union all
select 'function ' || p.oid::regprocedure::text || ' secdef=' || p.prosecdef || ' cfg=' || coalesce(p.proconfig::text, '')
       || ' md5=' || md5(pg_get_functiondef(p.oid))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
union all
select 'view ' || c.relname || ' reloptions=' || coalesce(c.reloptions::text, '') || ' md5=' || md5(pg_get_viewdef(c.oid))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'v'
union all
select 'exec ' || p.oid::regprocedure::text || ' ' || r.role || '=' || has_function_privilege(r.role, p.oid, 'execute')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  cross join (values ('anon'), ('authenticated'), ('service_role')) as r(role)
 where n.nspname = 'public'
union all
select 'table_priv ' || table_name || ' ' || grantee || ' ' || privilege_type
  from information_schema.role_table_grants
 where table_schema = 'public' and grantee in ('anon', 'authenticated', 'service_role')
union all
select 'column_priv ' || table_name || '.' || column_name || ' ' || grantee || ' ' || privilege_type
  from information_schema.column_privileges
 where table_schema = 'public' and grantee in ('anon', 'authenticated')
union all
select 'column ' || table_name || '.' || column_name || ' ' || data_type
  from information_schema.columns where table_schema = 'public'
union all
select 'rls ' || c.relname || ' ' || c.relrowsecurity
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r'
union all
select 'policy ' || tablename || ' ' || policyname || ' ' || cmd || ' ' || array_to_string(roles, ',') || ' md5=' || md5(coalesce(qual, '') || coalesce(with_check, ''))
  from pg_policies where schemaname = 'public'
order by 1;
