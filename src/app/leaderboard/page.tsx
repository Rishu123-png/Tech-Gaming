import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "@/components/ui/Container";
import { LeaderboardBoard } from "@/components/leaderboard/LeaderboardBoard";
import { EmptyState } from "@/components/ui/EmptyState";
import { listPublicTournaments } from "@/lib/registration/queries";
import { getPublicStandings } from "@/lib/leaderboard/queries";
import type { LeaderboardEntry, LeaderboardMode } from "@/lib/leaderboard/types";
import type { PublicTournament } from "@/lib/registration/types";
import { cn } from "@/lib/cn";

export const metadata: Metadata = {
  title: "Leaderboard",
  description: "TECH GAMER Solo and Squad standings: points, wins and kills from completed matches.",
};

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string | string[]; tournament?: string | string[] }>;
}) {
  const { mode, tournament } = await searchParams;
  const initialMode: LeaderboardMode = mode === "squad" ? "squad" : "solo";
  const requested = typeof tournament === "string" ? tournament : undefined;

  const list = await listPublicTournaments();
  const tournaments: PublicTournament[] = list.ok ? list.data : [];
  // Default: the most recent tournament (latest start date). The list is ordered by start date, ascending.
  const selected: PublicTournament | null = tournaments.find((t) => t.id === requested) ?? tournaments[tournaments.length - 1] ?? null;

  let solo: LeaderboardEntry[] = [];
  let squad: LeaderboardEntry[] = [];
  let loadError = !list.ok;
  if (selected) {
    const [s, q] = await Promise.all([getPublicStandings(selected.id, "solo"), getPublicStandings(selected.id, "squad")]);
    if (s.ok) solo = s.entries;
    else loadError = true;
    if (q.ok) squad = q.entries;
    else loadError = true;
  }

  return (
    <>
      <section className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="absolute inset-0 bg-grid opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
        <Container className="relative py-14 sm:py-20">
          <div className="max-w-2xl">
            <p className="font-display text-sm font-bold uppercase tracking-[0.22em] text-blue">Leaderboard</p>
            <h1 className="mt-3 font-display text-5xl leading-[0.92] font-extrabold uppercase sm:text-7xl">Standings</h1>
            <p className="mt-5 text-base leading-relaxed text-mist sm:text-lg">
              Solo players and squads are ranked separately, by points earned in completed matches.
            </p>
          </div>
        </Container>
      </section>

      <section className="py-10 sm:py-14">
        <Container className="max-w-5xl">
          {tournaments.length === 0 ? (
            <EmptyState
              title="No tournaments yet"
              description={list.ok ? "Standings appear once a tournament has completed matches." : "Tournaments could not be loaded right now. Refresh the page to try again."}
              className="rounded-lg border border-dashed border-line-strong"
            />
          ) : (
            <>
              <nav aria-label="Tournament" className="mb-8">
                <ul className="flex flex-wrap gap-2">
                  {tournaments.map((t) => {
                    const current = selected?.id === t.id;
                    return (
                      <li key={t.id}>
                        <Link
                          href={`/leaderboard?tournament=${encodeURIComponent(t.id)}&mode=${initialMode}`}
                          aria-current={current ? "page" : undefined}
                          className={cn(
                            "inline-flex min-h-11 items-center rounded-md border px-4 font-display text-sm font-bold uppercase tracking-wide transition-colors",
                            current ? "border-blue bg-blue/10 text-paper" : "border-line text-mist hover:border-line-strong hover:text-paper",
                          )}
                        >
                          {t.title}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </nav>
              <LeaderboardBoard initialMode={initialMode} solo={solo} squad={squad} error={loadError} />
            </>
          )}
        </Container>
      </section>
    </>
  );
}
