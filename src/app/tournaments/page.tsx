import type { Metadata } from "next";
import { Container } from "@/components/ui/Container";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorPanel } from "@/components/registration/display";
import { TournamentCard } from "@/components/tournaments/TournamentCard";
import { listPublicTournaments } from "@/lib/registration/queries";

export const metadata: Metadata = {
  title: "Tournaments",
  description: "Browse published TECH GAMER Free Fire tournaments, with format, registration deadline and status.",
};

/** Real tournaments from the database. Drafts and seeded demo rows are never listed. */
export default async function TournamentsPage() {
  const result = await listPublicTournaments();

  return (
    <>
      <section className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="absolute inset-0 bg-grid opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
        <div aria-hidden className="pointer-events-none absolute -right-32 -top-32 size-96 rounded-full bg-purple/15 blur-[120px] animate-ambient-b" />
        <Container className="relative py-14 sm:py-20">
          <div className="max-w-2xl">
            <p className="animate-fade-up font-display text-sm font-bold uppercase tracking-[0.22em] text-blue">Tournaments</p>
            <h1 className="animate-fade-up mt-3 font-display text-5xl leading-[0.92] font-extrabold uppercase [animation-delay:80ms] sm:text-7xl">
              Tournament hub
            </h1>
            <p className="animate-fade-up mt-5 text-base leading-relaxed text-mist [animation-delay:160ms] sm:text-lg">
              Published Solo and Squad events. Sign in to your dashboard to register.
            </p>
          </div>
        </Container>
      </section>

      <section aria-labelledby="tournament-list" className="py-10 sm:py-14">
        <Container>
          <h2 id="tournament-list" className="sr-only">
            Published tournaments
          </h2>
          {!result.ok ? (
            <ErrorPanel title="We couldn't load tournaments" body="Refresh the page in a moment. If it keeps happening, contact TECH GAMER support." />
          ) : result.data.length === 0 ? (
            <EmptyState title="No tournaments are published yet" description="When TECH GAMER publishes a tournament, it appears here with its format and registration deadline." />
          ) : (
            <ul className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {result.data.map((t) => (
                <li key={t.id}>
                  <TournamentCard tournament={t} />
                </li>
              ))}
            </ul>
          )}
        </Container>
      </section>
    </>
  );
}
