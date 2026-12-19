-- ROLLBACK for Migration C (20261218100900). Restores the pre-C client EXECUTE grants
-- (PUBLIC plus the default Supabase client roles).
begin;

grant execute on function public.guard_legal_document_versions()
  to public, anon, authenticated, service_role;

commit;
