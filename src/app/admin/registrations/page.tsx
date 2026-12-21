import type { Metadata } from "next";
import Link from "next/link";
import { FormatTag, LoadError, PageHeader, Pagination, RegistrationStatusChip, TournamentStatusChip, inputClass, selectClass } from "@/components/admin/AdminUi";
import { formatIst } from "@/components/registration/display";
import { RPC_REGISTRATION_STATUS_FILTERS } from "@/lib/admin/constants";
import { buildQuery, parseRegistrationFilters, type SearchParams } from "@/lib/admin/filters";
import { listAdminRegistrations, listTournamentOptions } from "@/lib/admin/queries";

export const metadata: Metadata = { title: "Registrations" };

function failureText(reason: string) {
  if (reason === "forbidden") return "Your administrator access could not be confirmed. Sign in again and retry.";
  if (reason === "invalid") return "These filters are not supported. Clear them and try again.";
  return "Registrations could not be loaded right now. Refresh the page in a moment.";
}

export default async function AdminRegistrationsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const filters = parseRegistrationFilters(params);
  const [result, tournaments] = await Promise.all([listAdminRegistrations(filters), listTournamentOptions()]);

  const hasFilters = Boolean(filters.tournamentId || filters.format || filters.status || filters.search);
  const queryParams = {
    tournament: filters.tournamentId,
    format: filters.format,
    status: filters.status,
    q: filters.search,
  };
  const exportHref = `/admin/registrations/export${buildQuery(queryParams)}`;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Registration management"
        title="Registrations"
        description="Search and filter every registration, open a record for details, or export the current view as CSV."
        actions={
          <a
            href={exportHref}
            download
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-md border border-line-strong bg-panel px-5 font-display text-base font-bold uppercase tracking-wide text-paper hover:border-blue hover:text-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
          >
            Export CSV
          </a>
        }
      />

      <form method="get" role="search" aria-label="Filter registrations" className="grid gap-4 rounded-lg border border-line bg-panel p-5 shadow-card lg:grid-cols-[2fr_1.4fr_1fr_1fr_auto] lg:items-end">
        <div className="flex flex-col gap-2">
          <label htmlFor="q" className="font-display text-sm font-bold uppercase tracking-wider text-mist">
            Search
          </label>
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={filters.search}
            maxLength={80}
            placeholder="Player name, player ID, IGN, UID or squad"
            className={inputClass}
          />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="tournament" className="font-display text-sm font-bold uppercase tracking-wider text-mist">
            Tournament
          </label>
          <select id="tournament" name="tournament" defaultValue={filters.tournamentId ?? ""} className={selectClass}>
            <option value="">All tournaments</option>
            {tournaments.ok
              ? tournaments.data.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))
              : null}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="format" className="font-display text-sm font-bold uppercase tracking-wider text-mist">
            Format
          </label>
          <select id="format" name="format" defaultValue={filters.format ?? ""} className={selectClass}>
            <option value="">Solo and squad</option>
            <option value="solo">Solo</option>
            <option value="squad">Squad</option>
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="status" className="font-display text-sm font-bold uppercase tracking-wider text-mist">
            Status
          </label>
          <select id="status" name="status" defaultValue={filters.status ?? ""} className={selectClass}>
            <option value="">All statuses</option>
            {RPC_REGISTRATION_STATUS_FILTERS.includes("withdrawn") ? <option value="withdrawn">Withdrawn</option> : null}
          </select>
        </div>
        <div className="flex gap-3">
          <button type="submit" className="min-h-12 flex-1 rounded-md bg-purple px-5 font-display text-base font-bold uppercase tracking-wide text-white hover:bg-purple-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue lg:flex-none">
            Apply
          </button>
          {hasFilters ? (
            <Link href="/admin/registrations" className="inline-flex min-h-12 items-center rounded-md border border-line-strong px-4 font-display text-sm font-bold uppercase tracking-wide text-mist hover:text-paper">
              Clear
            </Link>
          ) : null}
        </div>
      </form>
      <p className="-mt-4 text-sm text-muted">
        The status filter currently offers Withdrawn only. Submitted, confirmed and rejected entries are shown in their rows, but filtering by them needs a database update (see the Milestone 5 gap list in docs/ADMIN_DASHBOARD.md).
      </p>

      {!result.ok ? (
        <LoadError message={failureText(result.reason)} />
      ) : result.data.rows.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-line-strong bg-panel/60 px-6 py-14 text-center">
          <h2 className="font-display text-2xl font-bold uppercase">{hasFilters ? "No registrations match these filters" : "No registrations yet"}</h2>
          <p className="max-w-md text-base text-mist">
            {hasFilters ? "Try a different search or clear the filters." : "Registrations appear here as players enter tournaments."}
          </p>
        </div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-line bg-panel shadow-card">
            <table className="w-full min-w-[1100px] border-collapse text-left text-sm">
              <caption className="sr-only">Registrations, page {filters.page}</caption>
              <thead className="bg-panel-raised text-xs font-display font-bold uppercase tracking-wider text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3">Player or squad</th>
                  <th scope="col" className="px-4 py-3">Tournament</th>
                  <th scope="col" className="px-4 py-3">Format</th>
                  <th scope="col" className="px-4 py-3">Status</th>
                  <th scope="col" className="px-4 py-3">Free Fire IGN</th>
                  <th scope="col" className="px-4 py-3">Free Fire UID</th>
                  <th scope="col" className="px-4 py-3">Registered (IST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {result.data.rows.map((r) => (
                  <tr key={r.registration_id} className="align-top hover:bg-panel-raised/60">
                    <th scope="row" className="px-4 py-4">
                      <Link href={`/admin/registrations/${r.registration_id}`} className="font-semibold text-paper underline-offset-4 hover:text-blue hover:underline">
                        {r.registration_format === "squad" ? (r.team_name ?? r.team_name_snapshot ?? "Unnamed squad") : (r.player_name ?? "Unnamed player")}
                      </Link>
                      <div className="mt-1 font-mono text-xs text-muted">{r.public_player_id ?? "No player ID"}</div>
                      {r.instagram_username || r.kick_username ? (
                        <div className="mt-1 text-xs text-muted">
                          {r.instagram_username ? `IG @${r.instagram_username}` : null}
                          {r.instagram_username && r.kick_username ? " · " : null}
                          {r.kick_username ? `Kick ${r.kick_username}` : null}
                        </div>
                      ) : null}
                    </th>
                    <td className="px-4 py-4">
                      <div className="text-paper">{r.tournament_title}</div>
                      <div className="mt-1">
                        <TournamentStatusChip status={r.tournament_status} />
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <FormatTag format={r.registration_format} />
                    </td>
                    <td className="px-4 py-4">
                      <RegistrationStatusChip status={r.registration_status} />
                    </td>
                    <td className="px-4 py-4 text-mist">{r.free_fire_ign ?? "—"}</td>
                    <td className="px-4 py-4 font-mono text-mist">{r.free_fire_uid ?? "—"}</td>
                    <td className="px-4 py-4 text-mist">{formatIst(r.registered_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            basePath="/admin/registrations"
            params={queryParams}
            page={result.data.page}
            hasNext={result.data.hasNext}
            pageSize={result.data.pageSize}
          />
        </>
      )}
    </div>
  );
}
