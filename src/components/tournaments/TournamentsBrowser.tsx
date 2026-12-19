"use client";

import { useMemo, useState } from "react";
import { TournamentCard } from "@/components/tournaments/TournamentCard";
import { Tabs } from "@/components/ui/Tabs";
import { EmptyState } from "@/components/ui/EmptyState";
import { ButtonLink } from "@/components/ui/Button";
import { demoTournaments, type Tournament, type TournamentFormat, type TournamentStatus } from "@/data/demo";

type StatusFilter = "all" | TournamentStatus;
type FormatFilter = "all" | TournamentFormat;

const statusTabs: { id: StatusFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "live", label: "Live" },
  { id: "upcoming", label: "Upcoming" },
  { id: "completed", label: "Completed" },
];

const formatTabs: { id: FormatFilter; label: string }[] = [
  { id: "all", label: "Solo & Squad" },
  { id: "Solo", label: "Solo" },
  { id: "Squad", label: "Squad" },
];

/**
 * Filterable tournament browser. Filtering is client-side over the demo array today; the same
 * props shape will receive server-fetched tournaments in a later milestone.
 */
export function TournamentsBrowser({ tournaments = demoTournaments }: { tournaments?: Tournament[] }) {
  const [status, setStatus] = useState<StatusFilter>("all");
  const [format, setFormat] = useState<FormatFilter>("all");

  const counts = useMemo(() => {
    const byStatus = (s: StatusFilter) =>
      tournaments.filter((t) => (s === "all" || t.status === s) && (format === "all" || t.format === format)).length;
    return { all: byStatus("all"), live: byStatus("live"), upcoming: byStatus("upcoming"), completed: byStatus("completed") };
  }, [tournaments, format]);

  const results = useMemo(
    () =>
      tournaments.filter(
        (t) => (status === "all" || t.status === status) && (format === "all" || t.format === format),
      ),
    [tournaments, status, format],
  );

  const clear = () => {
    setStatus("all");
    setFormat("all");
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-panel/60 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <Tabs
          label="Filter by status"
          items={statusTabs.map((t) => ({ ...t, count: counts[t.id] }))}
          value={status}
          onChange={setStatus}
          panelId="tournament-results"
          layout="grid"
          className="w-full sm:w-auto"
        />
        <Tabs
          label="Filter by format"
          items={formatTabs}
          value={format}
          onChange={setFormat}
          size="sm"
          className="w-full sm:w-auto"
        />
      </div>

      <div className="flex items-center justify-between gap-4 text-sm text-mist" aria-live="polite">
        <p>
          Showing <span className="font-display text-base font-bold text-paper">{results.length}</span>{" "}
          {results.length === 1 ? "tournament" : "tournaments"}
        </p>
        {status !== "all" || format !== "all" ? (
          <button
            type="button"
            onClick={clear}
            className="min-h-10 rounded-sm font-display text-sm font-bold uppercase tracking-wide text-blue underline-offset-4 hover:text-paper hover:underline"
          >
            Clear filters
          </button>
        ) : null}
      </div>

      <div id="tournament-results" role="tabpanel" key={`${status}-${format}`} className="min-h-64">
        {results.length > 0 ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {results.map((t, i) => (
              <div
                key={t.id}
                className="animate-fade-up"
                style={{ animationDelay: `${Math.min(i, 8) * 70}ms` }}
              >
                <TournamentCard tournament={t} />
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            title="No tournaments match"
            description="Nothing is listed for this combination of status and format yet. Try another filter, or check back when new events are announced."
            action={
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={clear}
                  className="inline-flex min-h-12 items-center rounded-md border border-line-strong bg-panel px-5 font-display text-base font-bold uppercase tracking-wide text-paper transition-colors duration-200 hover:border-blue hover:text-blue active:scale-[0.98]"
                >
                  Show all tournaments
                </button>
                <ButtonLink href="/signup" variant="ghost">
                  Create an account
                </ButtonLink>
              </div>
            }
          />
        )}
      </div>
    </div>
  );
}
