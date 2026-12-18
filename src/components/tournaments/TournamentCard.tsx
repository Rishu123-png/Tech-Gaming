import Link from "next/link";
import { ArrowRight, Coins, Trophy, Users, CalendarDays } from "lucide-react";
import { DemoBadge, FormatBadge, StatusBadge } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";
import type { Tournament } from "@/data/demo";

const ctaByStatus = {
  upcoming: { label: "Register", href: "/signup" },
  live: { label: "View live", href: "/tournaments" },
  completed: { label: "View results", href: "/tournaments" },
} as const;

/** Standard tournament card. `compact` renders a dense row for category lists. */
export function TournamentCard({
  tournament,
  variant = "default",
  className,
}: {
  tournament: Tournament;
  variant?: "default" | "compact";
  className?: string;
}) {
  const cta = ctaByStatus[tournament.status];

  if (variant === "compact") {
    return (
      <Link
        href={cta.href}
        className={cn(
          "group flex items-center justify-between gap-4 rounded-md border border-line bg-panel px-4 py-4 transition-colors duration-200 hover:border-line-strong hover:bg-panel-raised",
          className,
        )}
      >
        <div className="min-w-0">
          <p className="font-display text-xl font-bold uppercase leading-tight [overflow-wrap:anywhere]">{tournament.title}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-mist">
            <span>{tournament.format}</span>
            <span aria-hidden className="text-line-strong">/</span>
            <span>{tournament.entry} entry</span>
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <StatusBadge status={tournament.status} />
          <ArrowRight aria-hidden className="size-4 text-muted transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-blue" />
        </div>
      </Link>
    );
  }

  const filledPct = tournament.slots ? Math.round((tournament.slots.filled / tournament.slots.total) * 100) : null;

  return (
    <article
      className={cn(
        "group flex h-full flex-col rounded-lg border border-line bg-panel p-5 shadow-card transition-colors duration-200 hover:border-line-strong sm:p-6",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <FormatBadge format={tournament.format} />
          <StatusBadge status={tournament.status} />
        </div>
        <DemoBadge className="hidden sm:inline-flex" />
      </div>

      <h3 className="mt-5 font-display text-3xl leading-[0.98] font-extrabold uppercase sm:text-4xl">
        {tournament.title}
      </h3>

      <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-line pt-5">
        <div>
          <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
            <Users aria-hidden className="size-3.5" /> Format
          </dt>
          <dd className="mt-1.5 font-display text-xl font-bold uppercase">
            {tournament.format === "Squad" ? "Squad · 4 players" : "Solo"}
          </dd>
        </div>
        <div>
          <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
            <Coins aria-hidden className="size-3.5" /> Entry
          </dt>
          <dd className="mt-1.5 font-display text-xl font-bold uppercase text-blue">{tournament.entry}</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
            <Trophy aria-hidden className="size-3.5" /> Prize
          </dt>
          <dd className="mt-1.5 text-sm leading-snug text-paper">{tournament.prize}</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
            <CalendarDays aria-hidden className="size-3.5" /> Schedule
          </dt>
          <dd className="mt-1.5 text-sm leading-snug text-paper">{tournament.schedule}</dd>
        </div>
      </dl>

      {tournament.slots && filledPct !== null ? (
        <div className="mt-6">
          <div className="flex items-center justify-between text-sm">
            <span className="text-mist">Slots filled (demo)</span>
            <span className="font-display font-bold tabular-nums">
              {tournament.slots.filled}/{tournament.slots.total}
            </span>
          </div>
          <div
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-line"
            role="progressbar"
            aria-label="Slots filled (demo)"
            aria-valuemin={0}
            aria-valuemax={tournament.slots.total}
            aria-valuenow={tournament.slots.filled}
          >
            <div className="h-full rounded-full bg-gradient-to-r from-purple to-blue" style={{ width: `${filledPct}%` }} />
          </div>
        </div>
      ) : null}

      <Link
        href={cta.href}
        className="mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2.5 rounded-md bg-purple px-5 font-display text-base font-bold uppercase tracking-wide text-white transition-colors duration-200 hover:bg-purple-hover focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-blue sm:mt-auto"
      >
        {cta.label}
        <ArrowRight aria-hidden className="size-5 transition-transform duration-200 group-hover:translate-x-0.5" />
      </Link>
    </article>
  );
}
