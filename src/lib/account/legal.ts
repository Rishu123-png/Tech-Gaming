import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SupabaseNotConfiguredError } from "@/lib/supabase/env";
import { legalReadiness, type LegalReadiness, type LegalVersionRow } from "./legal-status";

/**
 * Reads the current Terms and Privacy versions from the database (the source of truth).
 * Anonymous read access to legal_document_versions is allowed by RLS. Drafts are never current-and-published.
 */
export async function getLegalReadiness(): Promise<LegalReadiness> {
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch (err) {
    if (err instanceof SupabaseNotConfiguredError) return { ready: false, reason: "not-configured" };
    throw err;
  }

  const { data, error } = await supabase
    .from("legal_document_versions")
    .select("document_type, version, title, status, is_current")
    .eq("is_current", true);
  if (error) return { ready: false, reason: "unavailable" };
  return legalReadiness((data ?? []) as LegalVersionRow[]);
}
