import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import { DemoBadge } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";
import type { LeaderboardEntry } from "@/data/demo";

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

/**
 * Leaderboard table. Uses a true table on md+ and a stacked list on mobile,
 * so the layout never requires horizontal scrolling.
 */
export function LeaderboardTable({ entries, className }: { entries: LeaderboardEntry[]; className?: string }) {
  return (
    <div className={cn("overflow-hidden rounded-lg border border-line bg-panel shadow-card", className)}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
        <p className="font-display text-lg font-bold uppercase tracking-wide">Season standings</p>
        <DemoBadge />
      </div>

      <table className="hidden w-full md:table">
        <caption className="sr-only">Sample leaderboard, demonstration data only</caption>
        <thead>
          <tr className="border-b border-line text-left font-display text-xs font-bold uppercase tracking-[0.18em] text-muted">
            <th scope="col" className="w-24 px-6 py-4 font-bold">Rank</th>
            <th scope="col" className="px-6 py-4 font-bold">Player IGN</th>
            <th scope="col" className="w-36 px-6 py-4 text-right font-bold">Matches</th>
            <th scope="col" className="w-36 px-6 py-4 text-right font-bold">Points</th>
            <th scope="col" className="w-36 px-6 py-4 text-right font-bold">Position</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {entries.map((e) => (
            <tr key={e.ign} className="transition-colors hover:bg-panel-raised">
              <td className="px-6 py-4">
                <span
                  className={cn(
                    "font-display text-2xl font-extrabold tabular-nums",
                    e.rank === 1 ? "text-purple-soft" : "text-paper",
                  )}
                >
                  {String(e.rank).padStart(2, "0")}
                </span>
              </td>
              <th scope="row" className="px-6 py-4 text-left font-display text-xl font-bold uppercase tracking-wide">
                {e.ign}
              </th>
              <td className="px-6 py-4 text-right font-medium tabular-nums text-mist">{e.matches}</td>
              <td className="px-6 py-4 text-right font-display text-xl font-bold tabular-nums">{e.points}</td>
              <td className="px-6 py-4 text-right">
                <Movement value={e.movement} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ol className="divide-y divide-line md:hidden">
        {entries.map((e) => (
          <li key={e.ign} className="grid grid-cols-[3.25rem_1fr_auto] items-center gap-3 px-5 py-4">
            <span
              className={cn(
                "font-display text-2xl font-extrabold tabular-nums",
                e.rank === 1 ? "text-purple-soft" : "text-paper",
              )}
            >
              {String(e.rank).padStart(2, "0")}
            </span>
            <div className="min-w-0">
              <p className="truncate font-display text-xl font-bold uppercase tracking-wide">{e.ign}</p>
              <p className="mt-0.5 text-sm text-mist">
                {e.matches} matches · <Movement value={e.movement} />
              </p>
            </div>
            <p className="text-right">
              <span className="block font-display text-2xl font-extrabold tabular-nums">{e.points}</span>
              <span className="text-xs uppercase tracking-wider text-muted">pts</span>
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}
