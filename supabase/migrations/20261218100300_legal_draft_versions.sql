-- TECH GAMER — draft legal document versions (Milestone 3).
--
-- These rows are PLACEHOLDERS. They are labelled "DRAFT" and must be replaced by
-- the owner's reviewed Terms and Privacy Policy. To publish a new version:
--   1. insert the new version with status 'published' and published_at set;
--   2. move is_current to the new row (clear the old flag first);
--   3. existing acceptances remain as the historical record of the old version.
-- Do not present these drafts as final legal text.

insert into public.legal_document_versions (document_type, version, title, status, is_current, published_at)
values
  ('terms',   'draft-2026-12', 'DRAFT — Terms & Conditions (placeholder pending owner review)', 'draft', true, null),
  ('privacy', 'draft-2026-12', 'DRAFT — Privacy Policy (placeholder pending owner review)',     'draft', true, null);
