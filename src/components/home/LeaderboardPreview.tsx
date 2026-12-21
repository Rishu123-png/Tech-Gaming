import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { LeaderboardTable } from "@/components/leaderboard/LeaderboardTable";
import { listPublicTournaments } from "@/lib/registration/queries";
import { getPublicStandings } from "@/lib/leaderboard/queries";
import type { LeaderboardEntry } from "@/lib/leaderboard/types";

/**
 * Top solo standings of the most recent public tournament (latest start date). Real data only; empty until results exist.
 * listPublicTournaments orders by start date ascending, so the most recent tournament is the last one.
 */
export async function LeaderboardPreview() {
  const list = await listPublicTournaments();
  const latest = list.ok ? list.data[list.data.length - 1] : undefined;
  let entries: LeaderboardEntry[] = [];
  let failed = !list.ok;
  if (latest) {
    const standings = await getPublicStandings(latest.id, "solo");
    if (standings.ok) entries = standings.entries.slice(0, 6);
    else failed = true;
  }

  return (
    <section id="leaderboard" className="scroll-mt-20 border-b border-line py-16 sm:py-24">
      <Container>
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-start lg:gap-14">
          <div className="lg:sticky lg:top-28">
            <SectionHeader
              eyebrow="Leaderboard preview"
              title="Every point counts"
              description="Rank is built from points earned in completed matches, with wins and kills as tiebreakers."
            />
            <Link
              href="/leaderboard"
              className="group mt-8 inline-flex min-h-12 items-center gap-2 font-display text-lg font-bold uppercase tracking-wide text-blue transition-colors hover:text-paper"
            >
              Open full leaderboard
              <ArrowRight aria-hidden className="size-5 transition-transform duration-200 group-hover:translate-x-1" />
            </Link>
          </div>
          {failed ? (
            <div role="alert" className="rounded-lg border border-line bg-panel p-6">
              <p className="font-display text-lg font-bold uppercase tracking-wide">Standings could not be loaded</p>
              <p className="mt-2 text-sm leading-relaxed text-mist">Refresh the page to try again.</p>
            </div>
          ) : !latest ? (
            <EmptyState
              title="No tournaments yet"
              description="Standings appear once a tournament has completed matches."
              className="rounded-lg border border-dashed border-line-strong"
            />
          ) : (
            <LeaderboardTable entries={entries} caption="Solo standings" />
          )}
        </div>
      </Container>
    </section>
  );
}
