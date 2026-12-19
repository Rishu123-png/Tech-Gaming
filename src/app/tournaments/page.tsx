import type { Metadata } from "next";
import { Container } from "@/components/ui/Container";
import { DemoBadge } from "@/components/ui/Badge";
import { TournamentsBrowser } from "@/components/tournaments/TournamentsBrowser";
import { demoTournaments } from "@/data/demo";

export const metadata: Metadata = {
  title: "Tournaments",
  description: "Browse upcoming, live and completed TECH GAMER Free Fire tournaments, filtered by status and format.",
};

export default function TournamentsPage() {
  return (
    <>
      <section className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="absolute inset-0 bg-grid opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
        <div aria-hidden className="pointer-events-none absolute -right-32 -top-32 size-96 rounded-full bg-purple/15 blur-[120px] animate-ambient-b" />
        <Container className="relative py-14 sm:py-20">
          <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
            <div className="max-w-2xl">
              <p className="animate-fade-up font-display text-sm font-bold uppercase tracking-[0.22em] text-blue">Tournaments</p>
              <h1 className="animate-fade-up mt-3 font-display text-5xl leading-[0.92] font-extrabold uppercase [animation-delay:80ms] sm:text-7xl">
                Tournament hub
              </h1>
              <p className="animate-fade-up mt-5 text-base leading-relaxed text-mist [animation-delay:160ms] sm:text-lg">
                Find upcoming, live and completed Solo and Squad events. Entry is free at launch.
              </p>
            </div>
            <div className="animate-fade-up flex flex-col items-start gap-2 [animation-delay:240ms] md:items-end">
              <DemoBadge />
              <p className="max-w-xs text-sm text-muted md:text-right">
                All listings are demonstration data. Live events and registration arrive with the backend.
              </p>
            </div>
          </div>
        </Container>
      </section>

      <section className="py-10 sm:py-14">
        <Container>
          <TournamentsBrowser tournaments={demoTournaments} />
        </Container>
      </section>
    </>
  );
}
