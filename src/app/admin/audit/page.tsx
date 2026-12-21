import type { Metadata } from "next";
import Link from "next/link";
import { LoadError, PageHeader, Pagination, inputClass } from "@/components/admin/AdminUi";
import { formatIst } from "@/components/registration/display";
import { Panel } from "@/components/dashboard/Panel";
import { parseAuditFilters, type SearchParams } from "@/lib/admin/filters";
import { listAuditLogs } from "@/lib/admin/queries";

export const metadata: Metadata = { title: "Audit log" };

function detailSummary(details: Record<string, unknown>): string {
  const entries = Object.entries(details);
  if (entries.length === 0) return "No details";
  return entries
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") || "none" : v === null ? "none" : typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    .join(" · ");
}

export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const filters = parseAuditFilters(params);
  const result = await listAuditLogs(filters);
  const queryParams = { action: filters.action, target: filters.targetType, from: filters.from, to: filters.to };
  const hasFilters = Boolean(filters.action || filters.targetType || filters.from || filters.to);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Security"
        title="Audit log"
        description="Read-only record of administrator actions. Entries cannot be edited or deleted from the dashboard."
      />

      <form method="get" role="search" aria-label="Filter audit log" className="grid gap-4 rounded-lg border border-line bg-panel p-5 shadow-card md:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_auto] lg:items-end">
        <div className="flex flex-col gap-2">
          <label htmlFor="action" className="font-display text-sm font-bold uppercase tracking-wider text-mist">
            Action contains
          </label>
          <input id="action" name="action" defaultValue={filters.action} maxLength={100} placeholder="e.g. tournament" className={inputClass} />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="target" className="font-display text-sm font-bold uppercase tracking-wider text-mist">
            Target type
          </label>
          <input id="target" name="target" defaultValue={filters.targetType} maxLength={80} placeholder="e.g. tournament" className={inputClass} />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="from" className="font-display text-sm font-bold uppercase tracking-wider text-mist">
            From (IST)
          </label>
          <input id="from" name="from" type="date" defaultValue={filters.from ?? ""} className={inputClass} />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="to" className="font-display text-sm font-bold uppercase tracking-wider text-mist">
            To (IST)
          </label>
          <input id="to" name="to" type="date" defaultValue={filters.to ?? ""} className={inputClass} />
        </div>
        <div className="flex gap-3">
          <button type="submit" className="min-h-12 flex-1 rounded-md bg-purple px-5 font-display text-base font-bold uppercase tracking-wide text-white hover:bg-purple-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue lg:flex-none">
            Apply
          </button>
          {hasFilters ? (
            <Link href="/admin/audit" className="inline-flex min-h-12 items-center rounded-md border border-line-strong px-4 font-display text-sm font-bold uppercase tracking-wide text-mist hover:text-paper">
              Clear
            </Link>
          ) : null}
        </div>
      </form>

      {!result.ok ? (
        <LoadError message="The audit log could not be loaded right now. Refresh the page in a moment." />
      ) : result.data.rows.length === 0 ? (
        <Panel id="audit-empty" title="No audit entries">
          <p className="text-base text-mist">
            {hasFilters ? "No entries match these filters. Try a wider date range or clear the filters." : "No administrator actions have been recorded yet."}
          </p>
        </Panel>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-line bg-panel shadow-card">
            <table className="w-full min-w-[900px] border-collapse text-left text-sm">
              <caption className="sr-only">Audit log entries, newest first</caption>
              <thead className="bg-panel-raised text-xs font-display font-bold uppercase tracking-wider text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3">When (IST)</th>
                  <th scope="col" className="px-4 py-3">Action</th>
                  <th scope="col" className="px-4 py-3">Target type</th>
                  <th scope="col" className="px-4 py-3">Target ID</th>
                  <th scope="col" className="px-4 py-3">Actor ID</th>
                  <th scope="col" className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {result.data.rows.map((row) => (
                  <tr key={row.id} className="align-top hover:bg-panel-raised/60">
                    <td className="px-4 py-4 whitespace-nowrap text-mist">{formatIst(row.created_at)}</td>
                    <th scope="row" className="px-4 py-4 font-semibold text-paper">{row.action}</th>
                    <td className="px-4 py-4 text-mist">{row.target_type}</td>
                    <td className="px-4 py-4 font-mono text-xs text-mist break-all">{row.target_id ?? "—"}</td>
                    <td className="px-4 py-4 font-mono text-xs text-mist break-all">{row.actor_id ?? "Database owner (SQL, no user session)"}</td>
                    <td className="px-4 py-4 text-sm text-mist break-words max-w-md">{detailSummary(row.details)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            basePath="/admin/audit"
            params={queryParams}
            page={result.data.total === 0 ? 1 : filters.page}
            hasNext={filters.page * result.data.pageSize < result.data.total}
            total={result.data.total}
            pageSize={result.data.pageSize}
          />
        </>
      )}
    </div>
  );
}
