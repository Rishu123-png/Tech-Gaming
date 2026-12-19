/**
 * Pure rules for whether sign-up and onboarding may proceed, based on the current
 * Terms and Privacy versions. No server-only imports, so it is unit-testable.
 *
 * The database is authoritative (apply_onboarding accepts only a current, PUBLISHED version).
 * This check exists so the app can show a clear "paused" state instead of a failing form.
 */

export interface LegalVersionRow {
  document_type: "terms" | "privacy";
  version: string;
  title: string;
  status: "draft" | "published" | "retired";
  is_current: boolean;
}

export type LegalReadiness =
  | { ready: true; termsVersion: string; privacyVersion: string }
  | { ready: false; reason: "not-published" | "not-configured" | "unavailable" };

export function legalReadiness(rows: readonly LegalVersionRow[]): LegalReadiness {
  const current = (type: LegalVersionRow["document_type"]) =>
    rows.find((r) => r.document_type === type && r.is_current && r.status === "published");
  const terms = current("terms");
  const privacy = current("privacy");
  if (!terms || !privacy) return { ready: false, reason: "not-published" };
  return { ready: true, termsVersion: terms.version, privacyVersion: privacy.version };
}
