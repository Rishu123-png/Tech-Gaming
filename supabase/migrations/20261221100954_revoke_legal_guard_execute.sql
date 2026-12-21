-- Migration C: remove client-facing EXECUTE on the legal-version trigger function.
-- The trigger keeps firing: PostgreSQL checks EXECUTE when CREATE TRIGGER runs, not when the
-- trigger fires. Proven by tests/db/legal-guard-execute.test.ts.
-- Lock impact: catalog lock on pg_proc only. No table locks. No table or trigger changes.
-- Ownership: unchanged (REVOKE does not change owner).

begin;

revoke execute on function public.guard_legal_document_versions()
  from public, anon, authenticated, service_role;

commit;
