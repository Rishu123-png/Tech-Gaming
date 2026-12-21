import type { Metadata } from "next";
import { Container } from "@/components/ui/Container";
import { LeaderboardBoard } from "@/components/leaderboard/LeaderboardBoard";
import type { LeaderboardEntry, LeaderboardMode } from "@/lib/leaderboard/types";

/**
 * Standings are not published by any database view yet. Until a ranking rule is agreed and a
 * public aggregate exists, both lists are empty and the page says so. Never add placeholder rows here.
 */
const solo: LeaderboardEntry[] = [];
const squad: LeaderboardEntry[] = [];

export const metadata: Metadata = {
  title: "Leaderboard",
  description: "TECH GAMER Solo and Squad leaderboards: rank, matches, points and position movement.",
};

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string | string[] }>;
}) {
  const { mode } = await searchParams;
  const initialMode: LeaderboardMode = mode === "squad" ? "squad" : "solo";

  return (
    <>
      <section className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="absolute inset-0 bg-grid opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
        <div aria-hidden className="pointer-events-none absolute -left-24 -top-24 size-96 rounded-full bg-blue/10 blur-[120px] animate-ambient-a" />
        <Container className="relative py-14 sm:py-20">
          <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
            <div className="max-w-2xl">
              <p className="animate-fade-up font-display text-sm font-bold uppercase tracking-[0.22em] text-blue">Leaderboard</p>
              <h1 className="animate-fade-up mt-3 font-display text-5xl leading-[0.92] font-extrabold uppercase [animation-delay:80ms] sm:text-7xl">
                Standings
              </h1>
              <p className="animate-fade-up mt-5 text-base leading-relaxed text-mist [animation-delay:160ms] sm:text-lg">
                Solo players and squads are ranked separately, by points earned across their matches.
              </p>
            </div>
            <div className="animate-fade-up flex flex-col items-start gap-2 [animation-delay:240ms] md:items-end">
              <p className="max-w-xs text-sm text-muted md:text-right">
                Standings appear once organisers publish match results.
              </p>
            </div>
          </div>
        </Container>
      </section>

      <section className="py-10 sm:py-14">
        <Container className="max-w-5xl">
          <LeaderboardBoard initialMode={initialMode} solo={solo} squad={squad} />
        </Container>
      </section>
    </>
  );
}
