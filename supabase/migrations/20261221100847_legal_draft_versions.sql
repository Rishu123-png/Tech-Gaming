-- TECH GAMER — draft legal document placeholders (Milestone 3).
--
-- These rows are PLACEHOLDERS, labelled "DRAFT". They are NOT current and cannot be
-- accepted: apply_onboarding requires a PUBLISHED, current version (see the
-- 20261218100400 migration). Sign-up and onboarding stay blocked until the owner's
-- reviewed Terms and Privacy Policy are published.
--
-- Publishing a version is done by the owner, as a reviewed database change
-- (see docs/SUPABASE_DEPLOYMENT.md, section "Publish the legal documents"):
--   1. insert the new version with status 'published' and published_at set;
--   2. clear is_current on the previous current row, then set it on the new row;
--   3. existing acceptances remain as the historical record of the old version.
-- Do not present these drafts as final legal text.

insert into public.legal_document_versions (document_type, version, title, status, is_current, published_at)
values
  ('terms',   'draft-2026-12', 'DRAFT — Terms & Conditions (placeholder pending owner review)', 'draft', false, null),
  ('privacy', 'draft-2026-12', 'DRAFT — Privacy Policy (placeholder pending owner review)',     'draft', false, null);
