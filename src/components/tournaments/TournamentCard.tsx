import Link from "next/link";
import { ArrowRight, CalendarDays, Clock3, Users } from "lucide-react";
import { FormatBadge, StatusBadge } from "@/components/ui/Badge";
import { formatIst } from "@/components/registration/display";
import { SLOTS_NOT_PUBLISHED, formatLabel } from "@/lib/registration/rules";
import type { PublicTournament } from "@/lib/registration/types";
import { cn } from "@/lib/cn";

/**
 * A real tournament from the database. The whole card links to its detail page (stretched link).
 * Slots are not stored, so the card says so instead of showing a number.
 */
export function TournamentCard({ tournament: t, className }: { tournament: PublicTournament; className?: string }) {
  const detailHref = `/tournaments/${t.id}`;
  const closes = formatIst(t.registration_deadline);
  const starts = formatIst(t.starts_at);

  return (
    <article className={cn("card-interactive group relative flex h-full flex-col rounded-lg border border-line bg-panel p-5 shadow-card sm:p-6 has-focus-visible:outline-2 has-focus-visible:outline-offset-3 has-focus-visible:outline-blue", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <FormatBadge format={formatLabel(t.format)} />
        <StatusBadge status={t.status} />
      </div>

      <h3 className="mt-5 font-display text-3xl leading-[0.98] font-extrabold uppercase [overflow-wrap:anywhere] sm:text-4xl">
        <Link href={detailHref} className="after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none">
          {t.title}
        </Link>
      </h3>

      <dl className="mt-6 grid grid-cols-1 gap-4 border-t border-line pt-5 sm:grid-cols-2">
        <div>
          <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
            <Users aria-hidden className="size-3.5" /> Format
          </dt>
          <dd className="mt-1.5 text-[15px] text-paper">{t.format === "squad" ? "Squad · 4 players" : "Solo"}</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
            <Clock3 aria-hidden className="size-3.5" /> Registration closes
          </dt>
          <dd className="mt-1.5 text-[15px] text-paper">{closes ?? "Not set"}</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
            <CalendarDays aria-hidden className="size-3.5" /> Starts
          </dt>
          <dd className="mt-1.5 text-[15px] text-paper">{starts ?? "To be announced"}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Slots</dt>
          <dd className="mt-1.5 text-[15px] text-mist">{SLOTS_NOT_PUBLISHED}</dd>
        </div>
      </dl>

      <div className="mt-6 sm:mt-auto sm:pt-6">
        <span className="inline-flex min-h-11 items-center gap-2 font-display text-sm font-bold uppercase tracking-wide text-blue">
          View details
          <ArrowRight aria-hidden className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
        </span>
      </div>
    </article>
  );
}
