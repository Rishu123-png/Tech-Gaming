import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import { AnimatedNumber } from "@/components/motion/AnimatedNumber";
import { EmptyState } from "@/components/ui/EmptyState";
import { cn } from "@/lib/cn";
import type { LeaderboardEntry } from "@/lib/leaderboard/types";

function Movement({ value }: { value: number }) {
  if (value > 0)
    return (
      <span className="inline-flex items-center gap-1 font-display font-bold text-blue">
        <ArrowUp aria-hidden className="size-4" />
        <span className="sr-only">Up</span>
        {value}
      </span>
    );
  if (value < 0)
    return (
      <span className="inline-flex items-center gap-1 font-display font-bold text-live">
        <ArrowDown aria-hidden className="size-4" />
        <span className="sr-only">Down</span>
        {Math.abs(value)}
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 font-display font-bold text-muted">
      <Minus aria-hidden className="size-4" />
      <span className="sr-only">No change</span>
    </span>
  );
}

function RankNumber({ rank, className }: { rank: number; className?: string }) {
  return (
    <span className={cn("font-display text-2xl font-extrabold tabular-nums", rank === 1 ? "text-purple-soft" : "text-paper", className)}>
      {String(rank).padStart(2, "0")}
    </span>
  );
}

/**
 * Leaderboard table: true table on md+, stacked cards on mobile. With no entries it shows an
 * honest empty state instead of placeholder rows. `animate` counts points up on mount.
 */
export function LeaderboardTable({
  entries,
  nameLabel = "Player IGN",
  caption,
  emptyMessage = "No standings have been published yet. Points appear here once organisers publish match results.",
  animate = false,
  className,
}: {
  entries: LeaderboardEntry[];
  nameLabel?: string;
  caption: string;
  emptyMessage?: string;
  animate?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("overflow-hidden rounded-lg border border-line bg-panel shadow-card", className)}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
        <h2 className="font-display text-lg font-bold uppercase tracking-wide">{caption}</h2>
      </div>

      {entries.length === 0 ? (
        <EmptyState title="No standings yet" description={emptyMessage} className="rounded-none border-0 bg-transparent" />
      ) : (
        <>
          <div className="hidden md:block">
            <table className="w-full">
              <caption className="sr-only">{caption}</caption>
              <thead>
                <tr className="border-b border-line text-left font-display text-xs font-bold uppercase tracking-[0.18em] text-muted">
                  <th scope="col" className="w-28 px-6 py-4 font-bold">Rank</th>
                  <th scope="col" className="px-6 py-4 font-bold">{nameLabel}</th>
                  <th scope="col" className="w-36 px-6 py-4 text-right font-bold">Matches</th>
                  <th scope="col" className="w-36 px-6 py-4 text-right font-bold">Points</th>
                  <th scope="col" className="w-36 px-6 py-4 text-right font-bold">Position</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {entries.map((e) => (
                  <tr key={e.rank} className="transition-colors duration-200 hover:bg-panel-raised">
                    <td className="px-6 py-4">
                      <RankNumber rank={e.rank} />
                    </td>
                    <th scope="row" className="px-6 py-4 text-left font-display text-xl font-bold uppercase tracking-wide">
                      {e.name}
                    </th>
                    <td className="px-6 py-4 text-right font-medium tabular-nums text-mist">{e.matches}</td>
                    <td className="px-6 py-4 text-right font-display text-xl font-bold tabular-nums">
                      {animate ? <AnimatedNumber value={e.points} /> : e.points}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <Movement value={e.movement} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ol className="divide-y divide-line md:hidden">
            {entries.map((e) => (
              <li key={e.rank} className="grid grid-cols-[3.25rem_1fr_auto] items-center gap-3 px-5 py-4">
                <RankNumber rank={e.rank} />
                <div className="min-w-0">
                  <p className="truncate font-display text-xl font-bold uppercase tracking-wide">{e.name}</p>
                  <p className="mt-0.5 text-sm text-mist">
                    {e.matches} matches · <Movement value={e.movement} />
                  </p>
                </div>
                <p className="text-right">
                  <span className="block font-display text-2xl font-extrabold tabular-nums">
                    {animate ? <AnimatedNumber value={e.points} /> : e.points}
                  </span>
                  <span className="text-xs uppercase tracking-wider text-muted">pts</span>
                </p>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
