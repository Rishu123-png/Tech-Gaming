import { ArrowRight, Info } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { Container } from "@/components/ui/Container";
import { DemoBadge, StatusBadge, FormatBadge } from "@/components/ui/Badge";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { featuredTournament as t } from "@/data/demo";

export function FeaturedTournament() {
  const pct = t.slots ? Math.round((t.slots.filled / t.slots.total) * 100) : 0;
  return (
    <section id="featured" className="scroll-mt-20 border-b border-line py-16 sm:py-24">
      <Container>
        <SectionHeader
          eyebrow="Featured tournament"
          title="Next up in the arena"
          description="A sample squad event showing how tournament details will be presented once live data is connected."
          action={<DemoBadge />}
        />

        <article className="mt-10 grid grid-cols-1 overflow-hidden md:mt-12 rounded-lg border border-line bg-panel shadow-card md:mt-12 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)]">
          {/* Typographic key-visual panel: original, no third-party artwork. */}
          <div className="relative flex min-h-56 flex-col justify-between overflow-hidden border-b border-line bg-ink-raised p-6 sm:p-8 lg:border-r lg:border-b-0">
            <div aria-hidden className="absolute inset-0 bg-grid opacity-70 [mask-image:linear-gradient(to_bottom,black,transparent)]" />
            <div aria-hidden className="absolute -right-24 -top-24 size-72 rounded-full bg-purple/25 blur-3xl" />
            <div aria-hidden className="absolute -bottom-28 -left-16 size-64 rounded-full bg-blue/15 blur-3xl" />
            <div className="relative flex items-center gap-3">
              <FormatBadge format={t.format} />
              <StatusBadge status={t.status} />
            </div>
            <div className="relative mt-10 lg:mt-0">
              <p className="font-display text-[clamp(6rem,18vw,11rem)] leading-[0.8] font-extrabold tabular-nums text-paper/95">
                04
              </p>
              <p className="mt-2 font-display text-2xl font-bold uppercase tracking-wide text-purple-soft sm:text-3xl">
                Players per squad
              </p>
            </div>
          </div>

          <div className="flex flex-col p-6 sm:p-8 lg:p-10">
            <h3 className="font-display text-4xl leading-[0.95] font-extrabold uppercase sm:text-5xl">{t.title}</h3>

            <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-6">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Entry fee</dt>
                <dd className="mt-1.5 font-display text-3xl font-bold uppercase text-blue">{t.entry}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Prize</dt>
                <dd className="mt-1.5 text-base font-semibold leading-snug">{t.prize}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Schedule</dt>
                <dd className="mt-1.5 text-base font-semibold leading-snug">{t.schedule}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Registration</dt>
                <dd className="mt-1.5 text-base font-semibold leading-snug">Squad leader submits</dd>
              </div>
            </dl>

            {t.slots ? (
              <div className="mt-8">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-mist">Squad slots filled (demo)</span>
                  <span className="font-display text-lg font-bold tabular-nums">
                    {t.slots.filled}/{t.slots.total}
                  </span>
                </div>
                <div
                  className="mt-2.5 h-2 overflow-hidden rounded-full bg-line"
                  role="progressbar"
                  aria-label="Squad slots filled (demo)"
                  aria-valuemin={0}
                  aria-valuemax={t.slots.total}
                  aria-valuenow={t.slots.filled}
                >
                  <div className="h-full rounded-full bg-gradient-to-r from-purple to-blue" style={{ width: `${pct}%` }} />
                </div>
              </div>
            ) : null}

            <div className="mt-auto flex flex-col gap-3 pt-10 sm:flex-row">
              <ButtonLink
                href="/signup"
                size="lg"
                className="w-full sm:w-auto"
                icon={<ArrowRight aria-hidden className="size-5" />}
              >
                Register Squad
              </ButtonLink>
              <ButtonLink href="/rules" variant="secondary" size="lg" className="w-full sm:w-auto">
                Read rules
              </ButtonLink>
            </div>
            <p className="mt-6 flex gap-2.5 text-sm leading-relaxed text-muted">
              <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
              Demo listing. Squad registration is submitted by the squad leader for four players. Entry is free.
            </p>
          </div>
        </article>
      </Container>
    </section>
  );
}
