import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, CalendarDays, Check, ChevronRight, Coins, Trophy, Users } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { ButtonLink } from "@/components/ui/Button";
import { DemoBadge, FormatBadge, StatusBadge } from "@/components/ui/Badge";
import { demoTournaments, getTournamentById, type Tournament } from "@/data/demo";

// Only the demo IDs are valid routes; anything else returns a real 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return demoTournaments.map((t) => ({ id: t.id }));
}

type Params = Promise<{ id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { id } = await params;
  const t = getTournamentById(id);
  if (!t) return { title: "Tournament not found" };
  return { title: t.title, description: t.summary };
}

const formatNotes: Record<Tournament["format"], { heading: string; points: string[] }> = {
  Solo: {
    heading: "Solo format",
    points: [
      "One player per registration.",
      "Points are earned individually and shown on the Solo leaderboard.",
      "Each player registers with their own TECH GAMER account.",
    ],
  },
  Squad: {
    heading: "Squad format",
    points: [
      "A squad is four players.",
      "The squad leader submits the registration for all four players.",
      "All four player profiles must be complete before the squad is accepted.",
      "Squad points are shown on the Squad leaderboard.",
    ],
  },
};

export default async function TournamentDetailPage({ params }: { params: Params }) {
  const { id } = await params;
  const t = getTournamentById(id);
  if (!t) notFound();

  const format = formatNotes[t.format];
  const pct = t.slots ? Math.round((t.slots.filled / t.slots.total) * 100) : null;
  const leaderboardHref = t.format === "Squad" ? "/leaderboard?mode=squad" : "/leaderboard?mode=solo";

  return (
    <>
      <section className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="absolute inset-0 bg-grid opacity-50 [mask-image:linear-gradient(to_bottom,black,transparent_80%)]" />
        <div aria-hidden className="pointer-events-none absolute -left-32 top-0 size-[28rem] rounded-full bg-purple/15 blur-[120px] animate-ambient-a" />
        <Container className="relative py-12 sm:py-16">
          <nav aria-label="Breadcrumb" className="animate-fade-up">
            <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
              <li>
                <Link href="/" className="inline-flex min-h-8 items-center hover:text-paper">Home</Link>
              </li>
              <ChevronRight aria-hidden className="size-4" />
              <li>
                <Link href="/tournaments" className="inline-flex min-h-8 items-center hover:text-paper">Tournaments</Link>
              </li>
              <ChevronRight aria-hidden className="size-4" />
              <li aria-current="page" className="truncate text-paper">{t.title}</li>
            </ol>
          </nav>

          <div className="mt-8 flex flex-wrap items-center gap-2.5">
            <FormatBadge format={t.format} />
            <StatusBadge status={t.status} />
            <DemoBadge />
          </div>

          <h1 className="animate-fade-up mt-5 max-w-4xl font-display text-5xl leading-[0.92] font-extrabold uppercase [animation-delay:80ms] [overflow-wrap:anywhere] sm:text-7xl">
            {t.title}
          </h1>
          <p className="animate-fade-up mt-6 max-w-2xl text-lg leading-relaxed text-mist [animation-delay:160ms]">
            {t.summary}
          </p>
        </Container>
      </section>

      <section className="py-12 sm:py-16">
        <Container className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-14">
          <div className="flex flex-col gap-12">
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line md:grid-cols-4">
              {[
                { icon: Users, label: "Format", value: t.format === "Squad" ? "Squad · 4" : "Solo · 1" },
                { icon: Coins, label: "Entry", value: t.entry, tone: "text-blue" },
                { icon: Trophy, label: "Prize", value: t.prize.replace("Demo prize pool: ", "").replace("Demo prize: ", "") },
                { icon: CalendarDays, label: "Schedule", value: t.schedule },
              ].map((f) => (
                <div key={f.label} className="flex flex-col gap-2 bg-panel p-5">
                  <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                    <f.icon aria-hidden className="size-3.5" /> {f.label}
                  </p>
                  <p className={`font-display text-2xl leading-tight font-bold uppercase ${f.tone ?? "text-paper"}`}>{f.value}</p>
                </div>
              ))}
            </div>

            {t.slots && pct !== null ? (
              <div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-mist">{t.format === "Squad" ? "Squad" : "Player"} slots filled (demo)</span>
                  <span className="font-display text-lg font-bold tabular-nums">{t.slots.filled}/{t.slots.total}</span>
                </div>
                <div
                  className="mt-2.5 h-2 overflow-hidden rounded-full bg-line"
                  role="progressbar"
                  aria-label="Slots filled (demo)"
                  aria-valuemin={0}
                  aria-valuemax={t.slots.total}
                  aria-valuenow={t.slots.filled}
                >
                  <div className="h-full rounded-full bg-gradient-to-r from-purple to-blue" style={{ width: `${pct}%` }} />
                </div>
              </div>
            ) : null}

            <article aria-labelledby="format-heading">
              <h2 id="format-heading" className="font-display text-3xl font-extrabold uppercase sm:text-4xl">{format.heading}</h2>
              <ul className="mt-6 flex flex-col gap-4">
                {format.points.map((p) => (
                  <li key={p} className="flex gap-3 text-base leading-relaxed text-paper/90">
                    <span className="mt-1 flex size-5 shrink-0 items-center justify-center rounded-full bg-blue/15 text-blue">
                      <Check aria-hidden className="size-3" strokeWidth={3} />
                    </span>
                    {p}
                  </li>
                ))}
              </ul>
            </article>

            <article aria-labelledby="rules-heading" className="rounded-lg border border-line bg-panel p-6 sm:p-8">
              <h2 id="rules-heading" className="font-display text-3xl font-extrabold uppercase sm:text-4xl">Rules & schedule</h2>
              <p className="mt-4 text-base leading-relaxed text-mist">
                Match times and check-in windows are published by organisers for each event. Scoring and conduct rules
                apply to every tournament. Full rules are being finalised.
              </p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                <ButtonLink href={t.format === "Squad" ? "/rules#squad" : "/rules#solo"} variant="secondary">
                  Read {t.format} rules
                </ButtonLink>
                <ButtonLink href="/rules#general" variant="ghost">General rules</ButtonLink>
              </div>
            </article>
          </div>

          <aside className="lg:sticky lg:top-28 lg:self-start" aria-label="Registration">
            <div className="flex flex-col gap-5 rounded-lg border border-line bg-panel p-6 shadow-card">
              <p className="font-display text-sm font-bold uppercase tracking-[0.2em] text-blue">
                {t.status === "upcoming" ? "Registration" : t.status === "live" ? "Live now" : "Completed"}
              </p>
              {t.status === "upcoming" ? (
                <>
                  <h2 className="font-display text-3xl leading-tight font-extrabold uppercase">
                    {t.format === "Squad" ? "Register your squad" : "Register as a player"}
                  </h2>
                  <p className="text-sm leading-relaxed text-mist">
                    {t.format === "Squad"
                      ? "Squad leaders submit one registration for all four players."
                      : "Register with your own account. Entry is free."}
                  </p>
                  <ButtonLink href="/signup" size="lg" className="w-full" icon={<ArrowRight aria-hidden className="size-5" />}>
                    Create account to register
                  </ButtonLink>
                  <p className="text-xs leading-relaxed text-muted">
                    Accounts are not live yet. Registration opens with the player-accounts milestone.
                  </p>
                </>
              ) : (
                <>
                  <h2 className="font-display text-3xl leading-tight font-extrabold uppercase">
                    {t.status === "live" ? "Follow the action" : "Event closed"}
                  </h2>
                  <p className="text-sm leading-relaxed text-mist">
                    {t.status === "live"
                      ? "Live match updates will appear here once the Match Centre is available."
                      : "Results and standings from this event will be published here."}
                  </p>
                </>
              )}
              <div className="border-t border-line pt-5">
                <Link
                  href={leaderboardHref}
                  className="group inline-flex min-h-11 items-center gap-2 font-display text-base font-bold uppercase tracking-wide text-blue transition-colors duration-200 hover:text-paper"
                >
                  View {t.format} leaderboard
                  <ArrowRight aria-hidden className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
                </Link>
              </div>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-muted">
              Demonstration listing. Dates, prizes and slots are placeholders until organisers confirm them.
            </p>
          </aside>
        </Container>
      </section>
    </>
  );
}
