import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/Button";
import { formatIst } from "@/components/registration/display";
import { FormatTag, LoadError, PageHeader, Pagination, TournamentStatusChip, inputClass, selectClass } from "@/components/admin/AdminUi";
import { TOURNAMENT_FORMATS, TOURNAMENT_STATUSES, TOURNAMENT_STATUS_LABELS, type TournamentSortColumn } from "@/lib/admin/constants";
import { buildQuery, parseTournamentFilters, type SearchParams, type TournamentFilters } from "@/lib/admin/filters";
import { listAdminTournaments } from "@/lib/admin/queries";

export const metadata: Metadata = { title: "Tournaments" };

const SORT_LABELS: Record<TournamentSortColumn, string> = {
  created_at: "Created",
  title: "Title",
  starts_at: "Start",
  registration_deadline: "Registration deadline",
  status: "Status",
};

function failureText(reason: string) {
  if (reason === "forbidden") return "Your administrator access could not be confirmed. Sign in again and retry.";
  return "Tournaments could not be loaded right now. Refresh the page in a moment.";
}

/** Link that toggles direction when the same column is chosen again. */
function sortHref(f: TournamentFilters, column: TournamentSortColumn): string {
  const dir = f.sort === column && f.dir === "asc" ? "desc" : f.sort === column ? "asc" : column === "title" ? "asc" : "desc";
  return `/admin/tournaments${buildQuery({ q: f.search, status: f.status, format: f.format, sort: column, dir })}`;
}

export default async function AdminTournamentsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const filters = parseTournamentFilters(params);
  const result = await listAdminTournaments(filters);
  const hasFilters = Boolean(filters.search || filters.status || filters.format);
  const queryParams = { q: filters.search, status: filters.status, format: filters.format, sort: filters.sort, dir: filters.dir };

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Tournament management"
        title="Tournaments"
        description="Create, review and edit tournaments. Every create and change is recorded in the audit log automatically."
        actions={
          <ButtonLink href="/admin/tournaments/new" variant="primary">
            Create tournament
          </ButtonLink>
        }
      />

      <form method="get" role="search" aria-label="Filter tournaments" className="grid gap-4 rounded-lg border border-line bg-panel p-5 shadow-card md:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto] md:items-end">
        <div className="flex flex-col gap-2">
          <label htmlFor="q" className="font-display text-sm font-bold uppercase tracking-wider text-mist">
            Search
          </label>
          <input id="q" name="q" type="search" defaultValue={filters.search} placeholder="Title or slug" maxLength={80} className={inputClass} />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="status" className="font-display text-sm font-bold uppercase tracking-wider text-mist">
            Status
          </label>
          <select id="status" name="status" defaultValue={filters.status ?? ""} className={selectClass}>
            <option value="">All statuses</option>
            {TOURNAMENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {TOURNAMENT_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="format" className="font-display text-sm font-bold uppercase tracking-wider text-mist">
            Format
          </label>
          <select id="format" name="format" defaultValue={filters.format ?? ""} className={selectClass}>
            <option value="">All formats</option>
            {TOURNAMENT_FORMATS.map((f) => (
              <option key={f} value={f}>
                {f === "squad" ? "Squad" : "Solo"}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="sort" className="font-display text-sm font-bold uppercase tracking-wider text-mist">
            Sort by
          </label>
          <select id="sort" name="sort" defaultValue={filters.sort} className={selectClass}>
            {(Object.keys(SORT_LABELS) as TournamentSortColumn[]).map((c) => (
              <option key={c} value={c}>
                {SORT_LABELS[c]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="dir" className="font-display text-sm font-bold uppercase tracking-wider text-mist">
            Order
          </label>
          <select id="dir" name="dir" defaultValue={filters.dir} className={selectClass}>
            <option value="desc">Descending</option>
            <option value="asc">Ascending</option>
          </select>
        </div>
        <div className="flex gap-3">
          <button type="submit" className="min-h-12 flex-1 rounded-md bg-purple px-5 font-display text-base font-bold uppercase tracking-wide text-white hover:bg-purple-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue md:flex-none">
            Apply
          </button>
          {hasFilters ? (
            <Link href="/admin/tournaments" className="inline-flex min-h-12 items-center rounded-md border border-line-strong px-4 font-display text-sm font-bold uppercase tracking-wide text-mist hover:text-paper">
              Clear
            </Link>
          ) : null}
        </div>
      </form>

      {!result.ok ? (
        <LoadError message={failureText(result.reason)} />
      ) : result.data.rows.length === 0 ? (
        <div className="flex flex-col items-center gap-4 rounded-lg border border-dashed border-line-strong bg-panel/60 px-6 py-14 text-center">
          <h2 className="font-display text-2xl font-bold uppercase">{hasFilters ? "No tournaments match these filters" : "No tournaments yet"}</h2>
          <p className="max-w-md text-base text-mist">
            {hasFilters ? "Try a different search or clear the filters." : "Create the first tournament to start taking registrations."}
          </p>
          {hasFilters ? null : (
            <ButtonLink href="/admin/tournaments/new" variant="primary">
              Create tournament
            </ButtonLink>
          )}
        </div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-line bg-panel shadow-card">
            <table className="w-full min-w-[960px] border-collapse text-left text-sm">
              <caption className="sr-only">Tournaments, sorted by {SORT_LABELS[filters.sort]}, {filters.dir === "asc" ? "ascending" : "descending"}</caption>
              <thead className="bg-panel-raised text-xs font-display font-bold uppercase tracking-wider text-muted">
                <tr>
                  <SortableTh filters={filters} column="title" label="Title" />
                  <th scope="col" className="px-4 py-3">Slug</th>
                  <th scope="col" className="px-4 py-3">Game</th>
                  <th scope="col" className="px-4 py-3">Format</th>
                  <SortableTh filters={filters} column="status" label="Status" />
                  <SortableTh filters={filters} column="starts_at" label="Starts (IST)" />
                  <SortableTh filters={filters} column="registration_deadline" label="Registration closes" />
                  <SortableTh filters={filters} column="created_at" label="Created" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {result.data.rows.map((t) => (
                  <tr key={t.id} className="align-top hover:bg-panel-raised/60">
                    <th scope="row" className="px-4 py-4 font-semibold text-paper">
                      <Link href={`/admin/tournaments/${t.id}`} className="underline-offset-4 hover:text-blue hover:underline">
                        {t.title}
                      </Link>
                      {t.is_demo ? <span className="ml-2 rounded-sm border border-line-strong px-1.5 py-0.5 text-xs uppercase text-muted">Demo</span> : null}
                    </th>
                    <td className="px-4 py-4 font-mono text-xs text-mist">{t.slug}</td>
                    <td className="px-4 py-4 text-mist">Free Fire</td>
                    <td className="px-4 py-4">
                      <FormatTag format={t.format} />
                    </td>
                    <td className="px-4 py-4">
                      <TournamentStatusChip status={t.status} />
                    </td>
                    <td className="px-4 py-4 text-mist">{formatIst(t.starts_at) ?? "Not set"}</td>
                    <td className="px-4 py-4 text-mist">{formatIst(t.registration_deadline) ?? "Not set"}</td>
                    <td className="px-4 py-4 text-mist">{formatIst(t.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            basePath="/admin/tournaments"
            params={queryParams}
            page={filters.page}
            hasNext={result.data.rows.length > 0 && filters.page * result.data.pageSize < result.data.total}
            total={result.data.total}
            pageSize={result.data.pageSize}
          />
        </>
      )}
    </div>
  );
}

function SortableTh({ filters, column, label }: { filters: TournamentFilters; column: TournamentSortColumn; label: string }) {
  const active = filters.sort === column;
  const ariaSort = active ? (filters.dir === "asc" ? "ascending" : "descending") : "none";
  return (
    <th scope="col" aria-sort={ariaSort} className="px-4 py-3">
      <Link href={sortHref(filters, column)} className="inline-flex min-h-8 items-center gap-1.5 hover:text-paper">
        {label}
        <span aria-hidden className={active ? "text-blue" : "text-muted/50"}>
          {active ? (filters.dir === "asc" ? "▲" : "▼") : "↕"}
        </span>
      </Link>
    </th>
  );
}
