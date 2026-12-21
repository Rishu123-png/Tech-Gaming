import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/Button";
import { formatIst } from "@/components/registration/display";
import { DistributionBars, LoadError, Notice, PageHeader, RegistrationStatusChip, StatCard, TournamentStatusChip } from "@/components/admin/AdminUi";
import {
  getAdminOverview,
  listRecentRegistrations,
  listRecentTournaments,
  type AdminLoad,
  type AdminOverview,
  type AdminRegistrationRow,
  type AdminTournamentRow,
} from "@/lib/admin/queries";

export const metadata: Metadata = { title: "Overview" };

function failureText(reason: "not-configured" | "forbidden" | "invalid" | "unavailable") {
  if (reason === "forbidden") return "Your administrator access could not be confirmed. Sign in again and retry.";
  return "The dashboard numbers could not be loaded right now. Refresh the page in a moment.";
}

export default async function AdminOverviewPage() {
  const [overview, recentTournaments, recentRegistrations] = await Promise.all([
    getAdminOverview(),
    listRecentTournaments(5),
    listRecentRegistrations(5),
  ]);

  if (!overview.ok && overview.reason === "not-configured") {
    return <Notice title="Admin is not connected yet" body="The Supabase project is not configured for this site." />;
  }

  return (
    <div className="flex flex-col gap-10">
      <PageHeader
        eyebrow="Admin dashboard"
        title="Overview"
        description="Live counts from the database. Reload the page to refresh them."
        actions={
          <>
            <ButtonLink href="/admin/tournaments/new" variant="primary">
              Create tournament
            </ButtonLink>
            <ButtonLink href="/admin/registrations" variant="secondary">
              View registrations
            </ButtonLink>
          </>
        }
      />

      {!overview.ok ? (
        <LoadError message={failureText(overview.reason)} />
      ) : (
        <OverviewBody overview={overview.data} />
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <RecentTournaments result={recentTournaments} />
        <RecentRegistrations result={recentRegistrations} />
      </div>
    </div>
  );
}

function OverviewBody({ overview }: { overview: AdminOverview }) {
  const t = overview.tournaments;
  const r = overview.registrations;
  const p = overview.players;
  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby="stats-tournaments" className="flex flex-col gap-4">
        <h2 id="stats-tournaments" className="font-display text-sm font-bold uppercase tracking-[0.18em] text-mist">
          Tournaments
        </h2>
        <dl className="grid grid-cols-2 gap-4 lg:grid-cols-6">
          <StatCard label="Total" value={t.total} tone="blue" />
          <StatCard label="Draft" value={t.draft} />
          <StatCard label="Upcoming" value={t.upcoming} tone="blue" />
          <StatCard label="Live" value={t.live} tone="live" />
          <StatCard label="Completed" value={t.completed} />
          <StatCard label="Cancelled" value={t.cancelled} />
        </dl>
      </section>

      <section aria-labelledby="stats-registrations" className="flex flex-col gap-4">
        <h2 id="stats-registrations" className="font-display text-sm font-bold uppercase tracking-[0.18em] text-mist">
          Registrations
        </h2>
        <dl className="grid grid-cols-2 gap-4 lg:grid-cols-7">
          <StatCard label="Total" value={r.total} tone="purple" />
          <StatCard label="Submitted" value={r.submitted} tone="blue" />
          <StatCard label="Confirmed" value={r.confirmed} tone="purple" />
          <StatCard label="Rejected" value={r.rejected} tone="live" />
          <StatCard label="Withdrawn" value={r.withdrawn} />
          <StatCard label="Solo" value={r.solo} />
          <StatCard label="Squad" value={r.squad} />
        </dl>
      </section>

      <section aria-labelledby="stats-players" className="flex flex-col gap-4">
        <h2 id="stats-players" className="font-display text-sm font-bold uppercase tracking-[0.18em] text-mist">
          Players
        </h2>
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard label="Total players" value={p.total} tone="purple" />
          <StatCard label="Active" value={p.active} />
          <StatCard label="Suspended" value={p.suspended} tone="live" />
        </dl>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <DistributionBars
          title="Tournament status"
          emptyText="No tournaments yet. Status counts appear once a tournament is created."
          items={[
            { label: "Draft", value: t.draft, tone: "muted" },
            { label: "Upcoming", value: t.upcoming, tone: "blue" },
            { label: "Live", value: t.live, tone: "live" },
            { label: "Completed", value: t.completed, tone: "purple" },
            { label: "Cancelled", value: t.cancelled, tone: "muted" },
          ]}
        />
        <DistributionBars
          title="Registration status"
          emptyText="No registrations yet. Status counts appear once players register."
          items={[
            { label: "Submitted", value: r.submitted, tone: "blue" },
            { label: "Confirmed", value: r.confirmed, tone: "purple" },
            { label: "Rejected", value: r.rejected, tone: "live" },
            { label: "Withdrawn", value: r.withdrawn, tone: "muted" },
          ]}
        />
      </div>
    </div>
  );
}

function RecentTournaments({ result }: { result: AdminLoad<AdminTournamentRow[]> }) {
  return (
    <section aria-labelledby="recent-tournaments" className="rounded-lg border border-line bg-panel p-5 shadow-card sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 id="recent-tournaments" className="font-display text-xl font-bold uppercase">
          Recent tournaments
        </h2>
        <Link href="/admin/tournaments" className="py-2 text-sm font-semibold text-blue underline-offset-4 hover:underline">
          All tournaments
        </Link>
      </div>
      {!result.ok ? (
        <LoadError message={failureText(result.reason)} />
      ) : result.data.length === 0 ? (
        <p className="rounded-md border border-dashed border-line-strong px-4 py-8 text-center text-mist">
          No tournaments yet.{" "}
          <Link href="/admin/tournaments/new" className="font-semibold text-blue underline-offset-4 hover:underline">
            Create the first one
          </Link>
          .
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {result.data.map((t) => (
            <li key={t.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <Link href={`/admin/tournaments/${t.id}`} className="font-semibold text-paper underline-offset-4 hover:text-blue hover:underline">
                  {t.title}
                </Link>
                <p className="text-sm text-muted">Created {formatIst(t.created_at)}</p>
              </div>
              <TournamentStatusChip status={t.status} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RecentRegistrations({ result }: { result: AdminLoad<AdminRegistrationRow[]> }) {
  return (
    <section aria-labelledby="recent-registrations" className="rounded-lg border border-line bg-panel p-5 shadow-card sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 id="recent-registrations" className="font-display text-xl font-bold uppercase">
          Recent registrations
        </h2>
        <Link href="/admin/registrations" className="py-2 text-sm font-semibold text-blue underline-offset-4 hover:underline">
          All registrations
        </Link>
      </div>
      {!result.ok ? (
        <LoadError message={failureText(result.reason)} />
      ) : result.data.length === 0 ? (
        <p className="rounded-md border border-dashed border-line-strong px-4 py-8 text-center text-mist">No registrations yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {result.data.map((r) => (
            <li key={r.registration_id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <Link href={`/admin/registrations/${r.registration_id}`} className="font-semibold text-paper underline-offset-4 hover:text-blue hover:underline">
                  {r.player_name ?? r.team_name ?? r.team_name_snapshot ?? "Unnamed entry"}
                </Link>
                <p className="truncate text-sm text-muted">
                  {r.tournament_title} · {formatIst(r.registered_at)}
                </p>
              </div>
              <RegistrationStatusChip status={r.registration_status} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

