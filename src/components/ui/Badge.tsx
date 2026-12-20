import { cn } from "@/lib/cn";
/** Every status the database stores for a tournament (drafts are never shown to players). */
export type BadgeTournamentStatus = "upcoming" | "live" | "completed" | "cancelled";

const statusStyles: Record<BadgeTournamentStatus, { label: string; className: string; dot?: string }> = {
  upcoming: {
    label: "Upcoming",
    className: "border-blue/40 bg-blue/10 text-blue",
  },
  live: {
    label: "Live",
    className: "border-live/50 bg-live/10 text-live",
    dot: "live",
  },
  completed: {
    label: "Completed",
    className: "border-line-strong bg-panel-raised text-mist",
  },
  cancelled: {
    label: "Cancelled",
    className: "border-live/40 bg-panel-raised text-live",
  },
};

export function StatusBadge({ status, className }: { status: BadgeTournamentStatus; className?: string }) {
  const s = statusStyles[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-sm border px-2.5 py-1 font-display text-sm font-bold uppercase tracking-wider",
        s.className,
        className,
      )}
    >
      {s.dot === "live" ? (
        <span aria-hidden className="relative flex size-2">
          <span className="absolute inline-flex size-full animate-live-pulse rounded-full bg-live" />
          <span className="relative inline-flex size-2 rounded-full bg-live" />
        </span>
      ) : null}
      {s.label}
    </span>
  );
}

export function DemoBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-sm border border-dashed border-mist/40 px-2 py-0.5 font-display text-xs font-bold uppercase tracking-[0.18em] text-mist",
        className,
      )}
    >
      Demo data
    </span>
  );
}

export function FormatBadge({ format, className }: { format: "Solo" | "Squad"; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-sm bg-purple/15 px-2.5 py-1 font-display text-sm font-bold uppercase tracking-wider text-purple-soft",
        className,
      )}
    >
      {format}
    </span>
  );
}
