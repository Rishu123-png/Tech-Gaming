import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { getAdminAccess } from "@/lib/admin/access";
import { EXPORT_ROW_LIMIT } from "@/lib/admin/constants";
import { parseRegistrationFilters } from "@/lib/admin/filters";
import { fetchAllRegistrationsForExport, listTournamentOptions } from "@/lib/admin/queries";
import { buildCsv, exportFilename, istDateString } from "@/lib/admin/csv";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Administrator-only CSV export of registrations. Uses the same list_admin_registrations RPC and the same filter
 * parser as the table, so the export always matches the filtered view. It pages through the RPC (it does not
 * stop at the first page) and refuses, rather than truncates, when the result exceeds EXPORT_ROW_LIMIT.
 *
 * Personal data: the file includes only the columns an organiser needs to run a tournament. Instagram and Kick
 * usernames, e-mail addresses and dates of birth are not exported. See docs/ADMIN_DASHBOARD.md.
 */

const COLUMNS = [
  "Registration ID",
  "Tournament",
  "Tournament slug",
  "Tournament status",
  "Format",
  "Registration status",
  "Registered (UTC)",
  "Public player ID",
  "Player name",
  "Free Fire IGN",
  "Free Fire UID",
  "Team name",
] as const;

function denied(status: number, message: string) {
  return new NextResponse(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function GET(request: NextRequest) {
  const access = await getAdminAccess();
  if (access.status !== "admin") return denied(403, "Administrator access is required to export registrations.");

  const params = Object.fromEntries(request.nextUrl.searchParams.entries());
  const filters = parseRegistrationFilters(params);

  const result = await fetchAllRegistrationsForExport(filters, EXPORT_ROW_LIMIT);
  if (!result.ok) {
    if (result.reason === "forbidden") return denied(403, "Administrator access is required to export registrations.");
    if (result.reason === "invalid") return denied(422, "These filters could not be exported. Adjust them and try again.");
    return denied(503, "The export could not be created right now. Try again shortly.");
  }
  if (result.data.exceeded) {
    return denied(422, `This export has more than ${EXPORT_ROW_LIMIT.toLocaleString("en-IN")} rows. Narrow the filters and try again.`);
  }

  // Record the export before returning any data. If the audit row cannot be written, no file is sent.
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return denied(503, "The export could not be created right now. Try again shortly.");
  }
  const { error: auditError } = await supabase.rpc("record_admin_audit_event", {
    p_action: "registrations.exported",
    p_target_type: "registration_export",
    p_target_id: filters.tournamentId,
    p_details: {
      row_count: result.data.rows.length,
      format: filters.format,
      status: filters.status,
      has_search: filters.search.length > 0,
      tournament_id: filters.tournamentId,
    },
  });
  if (auditError) return denied(503, "The export could not be created right now. Try again shortly.");

  // Context for the file name: the tournament slug when one tournament is selected.
  let context = "all-tournaments";
  if (filters.tournamentId) {
    const options = await listTournamentOptions();
    const match = options.ok ? options.data.find((t) => t.id === filters.tournamentId) : undefined;
    context = match?.slug ?? "tournament";
  }
  if (filters.format) context = `${context}-${filters.format}`;
  if (filters.status) context = `${context}-${filters.status}`;

  const rows = result.data.rows.map((r) => [
    r.registration_id,
    r.tournament_title,
    r.tournament_slug,
    r.tournament_status,
    r.registration_format,
    r.registration_status,
    r.registered_at,
    r.public_player_id,
    r.player_name,
    r.free_fire_ign,
    r.free_fire_uid,
    r.team_name ?? r.team_name_snapshot,
  ]);

  const body = buildCsv(COLUMNS, rows);
  const filename = exportFilename(context, istDateString());
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
