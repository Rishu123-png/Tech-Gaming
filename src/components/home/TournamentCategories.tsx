import Link from "next/link";
import { Clock, Radio, CheckCircle2, ArrowRight } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { DemoBadge } from "@/components/ui/Badge";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { TournamentCard } from "@/components/tournaments/TournamentCard";
import { Reveal } from "@/components/motion/Reveal";
import { demoTournaments, type TournamentStatus } from "@/data/demo";
import { cn } from "@/lib/cn";

const categories: {
  status: TournamentStatus;
  label: string;
  description: string;
  icon: typeof Clock;
  tone: string;
}[] = [
  { status: "upcoming", label: "Upcoming", description: "Registration is open or opening soon.", icon: Clock, tone: "text-blue" },
  { status: "live", label: "Live", description: "Matches in progress right now.", icon: Radio, tone: "text-live" },
  { status: "completed", label: "Completed", description: "Finished events and published results.", icon: CheckCircle2, tone: "text-mist" },
];

export function TournamentCategories() {
  return (
    <section id="tournaments" className="scroll-mt-20 border-b border-line bg-ink-raised py-16 sm:py-24">
      <Container>
        <SectionHeader
          eyebrow="Tournament categories"
          title="Upcoming. Live. Done."
          description="Every tournament sits in one of three stages, so players always know what to join and what to watch."
          action={<DemoBadge />}
        />

        <div className="mt-10 grid grid-cols-1 gap-5 md:mt-12 lg:grid-cols-3 lg:gap-6">
          {categories.map((cat, catIndex) => {
            const items = demoTournaments.filter((t) => t.status === cat.status).slice(0, 2);
            const Icon = cat.icon;
            return (
              <Reveal key={cat.status} delay={catIndex * 120} className="h-full">
              <section
                aria-labelledby={`cat-${cat.status}`}
                className="flex h-full flex-col rounded-lg border border-line bg-panel p-5 sm:p-6"
              >
                <header className="flex items-start gap-4 border-b border-line pb-5">
                  <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-md bg-ink", cat.tone)}>
                    <Icon aria-hidden className="size-5" />
                  </span>
                  <div>
                    <h3 id={`cat-${cat.status}`} className="font-display text-3xl font-extrabold uppercase leading-none">
                      {cat.label}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-mist">{cat.description}</p>
                  </div>
                </header>
                <div className="mt-5 flex flex-1 flex-col gap-3">
                  {items.map((t) => (
                    <TournamentCard key={t.id} tournament={t} variant="compact" />
                  ))}
                </div>
              </section>
              </Reveal>
            );
          })}
        </div>

        <div className="mt-8 flex justify-center md:justify-start">
          <Link
            href="/tournaments"
            className="group inline-flex min-h-12 items-center gap-2 font-display text-lg font-bold uppercase tracking-wide text-blue transition-colors hover:text-paper"
          >
            View all tournaments
            <ArrowRight aria-hidden className="size-5 transition-transform duration-200 group-hover:translate-x-1" />
          </Link>
        </div>
      </Container>
    </section>
  );
}
