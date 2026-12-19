import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { LeaderboardTable } from "@/components/leaderboard/LeaderboardTable";
import { demoLeaderboard } from "@/data/demo";

export function LeaderboardPreview() {
  return (
    <section id="leaderboard" className="scroll-mt-20 border-b border-line py-16 sm:py-24">
      <Container>
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-start lg:gap-14">
          <div className="lg:sticky lg:top-28">
            <SectionHeader
              eyebrow="Leaderboard preview"
              title="Every point counts"
              description="Standings update automatically after each match. Rank is built from points earned across all your matches."
            />
            <p className="mt-6 max-w-md text-sm leading-relaxed text-muted">
              Sample rows below are demonstration data for layout review. They do not represent real players.
            </p>
            <Link
              href="/leaderboard"
              className="group mt-8 inline-flex min-h-12 items-center gap-2 font-display text-lg font-bold uppercase tracking-wide text-blue transition-colors hover:text-paper"
            >
              Open full leaderboard
              <ArrowRight aria-hidden className="size-5 transition-transform duration-200 group-hover:translate-x-1" />
            </Link>
          </div>
          <LeaderboardTable entries={demoLeaderboard} caption="Solo standings" />
        </div>
      </Container>
    </section>
  );
}
