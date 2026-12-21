import { AnimatedNumber } from "@/components/motion/AnimatedNumber";
import { EmptyState } from "@/components/ui/EmptyState";
import { cn } from "@/lib/cn";
import type { LeaderboardEntry } from "@/lib/leaderboard/types";

/** "1 win" / "2 wins": keeps the count and the word in agreement for screen readers and sighted users. */
function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function RankNumber({ rank, className }: { rank: number; className?: string }) {
  return (
    <span className={cn("font-display text-2xl font-extrabold tabular-nums", rank === 1 ? "text-purple-soft" : "text-paper", className)}>
      {String(rank).padStart(2, "0")}
    </span>
  );
}

/**
 * Standings table: a true table on md+, stacked cards on mobile. Equal ranks are shown as they are
 * (competition ranking). `animate` counts points up on mount.
 */
export function LeaderboardTable({
  entries,
  nameLabel = "Player IGN",
  caption,
  animate = false,
  className,
}: {
  entries: LeaderboardEntry[];
  nameLabel?: string;
  caption: string;
  animate?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("overflow-hidden rounded-lg border border-line bg-panel shadow-card", className)}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
        <h2 className="font-display text-lg font-bold uppercase tracking-wide">{caption}</h2>
      </div>

      {entries.length === 0 ? (
        <EmptyState
          title="No standings yet"
          description="Standings appear here once organisers publish completed matches for this tournament."
          className="rounded-none border-0 bg-transparent"
        />
      ) : (
        <>
          {/* A labelled, focusable scroll region: in narrow preview columns the table scrolls rather than being clipped. */}
          <div className="hidden overflow-x-auto md:block" role="region" aria-label={`${caption}, scrollable table`} tabIndex={0}>
            <table className="w-full">
              <caption className="sr-only">{caption}</caption>
              <thead>
                <tr className="border-b border-line text-left font-display text-xs font-bold uppercase tracking-[0.18em] text-muted">
                  <th scope="col" className="w-28 px-6 py-4 font-bold">Rank</th>
                  <th scope="col" className="px-6 py-4 font-bold">{nameLabel}</th>
                  <th scope="col" className="w-28 px-6 py-4 text-right font-bold">Matches</th>
                  <th scope="col" className="w-28 px-6 py-4 text-right font-bold">Wins</th>
                  <th scope="col" className="w-28 px-6 py-4 text-right font-bold">Kills</th>
                  <th scope="col" className="w-32 px-6 py-4 text-right font-bold">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {entries.map((e, i) => (
                  <tr key={`${e.rank}-${i}`} className="transition-colors duration-200 hover:bg-panel-raised">
                    <td className="px-6 py-4">
                      <RankNumber rank={e.rank} />
                    </td>
                    <th scope="row" className="px-6 py-4 text-left font-display text-xl font-bold uppercase tracking-wide">
                      {e.name}
                    </th>
                    <td className="px-6 py-4 text-right font-medium tabular-nums text-mist">{e.matches}</td>
                    <td className="px-6 py-4 text-right font-medium tabular-nums text-mist">{e.wins}</td>
                    <td className="px-6 py-4 text-right font-medium tabular-nums text-mist">{e.kills}</td>
                    <td className="px-6 py-4 text-right font-display text-xl font-bold tabular-nums">
                      {animate ? <AnimatedNumber value={e.points} /> : e.points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ol className="divide-y divide-line md:hidden">
            {entries.map((e, i) => (
              <li key={`${e.rank}-${i}`} className="grid grid-cols-[3.25rem_1fr_auto] items-center gap-3 px-5 py-4">
                <RankNumber rank={e.rank} />
                <div className="min-w-0">
                  <p className="truncate font-display text-xl font-bold uppercase tracking-wide">{e.name}</p>
                  <p className="mt-0.5 text-sm text-mist">
                    {count(e.matches, "match", "matches")} · {count(e.wins, "win", "wins")} · {count(e.kills, "kill", "kills")}
                  </p>
                </div>
                <p className="text-right">
                  <span className="block font-display text-2xl font-extrabold tabular-nums">
                    {animate ? <AnimatedNumber value={e.points} /> : e.points}
                  </span>
                  <span className="text-xs uppercase tracking-wider text-muted">points</span>
                </p>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
