import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Flag, Medal, Users } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { ButtonLink } from "@/components/ui/Button";
import { InstagramButton, KickButton } from "@/components/social/SocialButtons";
import { Reveal } from "@/components/motion/Reveal";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: "About",
  description: "About TECH GAMER: a Free Fire tournament and esports platform for Solo and Squad competition.",
};

const pillars = [
  {
    icon: Flag,
    title: "Compete fairly",
    body: "Free entry, published rules and verified player profiles, so every match is decided on the scoreboard.",
  },
  {
    icon: Medal,
    title: "Reward consistency",
    body: "Points build over every match you play. A steady run matters as much as a single big finish.",
  },
  {
    icon: Users,
    title: "Build the community",
    body: "Solo players and squads share one arena, with livestreams, announcements and a home for competitive Free Fire.",
  },
];

const modules = [
  { name: "Public tournament pages", status: "In preview" },
  { name: "Solo and Squad leaderboards", status: "In preview" },
  { name: "Player accounts and reusable profiles", status: "Planned" },
  { name: "Squad management", status: "Planned" },
  { name: "Match Centre", status: "Planned" },
  { name: "Results and tournament history", status: "Planned" },
];

export default function AboutPage() {
  return (
    <>
      <section className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="absolute inset-0 bg-grid opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
        <div aria-hidden className="pointer-events-none absolute -right-32 top-10 size-[26rem] rounded-full bg-purple/15 blur-[120px] animate-ambient-b" />
        <Container className="relative py-16 sm:py-24">
          <p className="animate-fade-up font-display text-sm font-bold uppercase tracking-[0.22em] text-blue">About TECH GAMER</p>
          <h1 className="animate-fade-up mt-3 max-w-4xl font-display text-5xl leading-[0.92] font-extrabold uppercase [animation-delay:80ms] sm:text-7xl">
            An arena built for competitive Free Fire
          </h1>
          <p className="animate-fade-up mt-6 max-w-2xl text-lg leading-relaxed text-mist [animation-delay:160ms] sm:text-xl">
            TECH GAMER is an independent tournament platform for Free Fire players. We run Solo and Squad competition,
            track every result, and give players a rank that means something.
          </p>
          <div className="animate-fade-up mt-10 flex flex-col gap-3 [animation-delay:240ms] sm:flex-row">
            <ButtonLink href="/tournaments" size="lg" icon={<ArrowRight aria-hidden className="size-5" />}>
              Explore tournaments
            </ButtonLink>
            <ButtonLink href="/rules" variant="secondary" size="lg">Read the rules</ButtonLink>
          </div>
        </Container>
      </section>

      <section className="py-16 sm:py-24">
        <Container>
          <Reveal>
            <h2 className="font-display text-4xl leading-[0.95] font-extrabold uppercase sm:text-5xl">Why we exist</h2>
          </Reveal>
          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-3">
            {pillars.map((p, i) => (
              <Reveal key={p.title} delay={i * 120} className="h-full">
                <article className="card-interactive flex h-full flex-col rounded-lg border border-line bg-panel p-6 sm:p-7">
                  <span className="flex size-12 items-center justify-center rounded-md bg-purple/10 text-purple-soft">
                    <p.icon aria-hidden className="size-6" />
                  </span>
                  <h3 className="mt-6 font-display text-3xl font-extrabold uppercase">{p.title}</h3>
                  <p className="mt-3 text-base leading-relaxed text-mist">{p.body}</p>
                </article>
              </Reveal>
            ))}
          </div>
        </Container>
      </section>

      <section className="border-y border-line bg-ink-raised py-16 sm:py-24">
        <Container className="grid grid-cols-1 gap-12 lg:grid-cols-2 lg:gap-16">
          <Reveal>
            <h2 className="font-display text-4xl leading-[0.95] font-extrabold uppercase sm:text-5xl">What we are building</h2>
            <p className="mt-5 max-w-lg text-base leading-relaxed text-mist sm:text-lg">
              The platform is being built in stages. Each module below is either previewed in this site or planned for
              a later release. Dates are not yet committed.
            </p>
          </Reveal>
          <Reveal delay={120}>
            <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-panel">
              {modules.map((m) => (
                <li key={m.name} className="flex items-center justify-between gap-4 px-5 py-4 sm:px-6">
                  <span className="text-base font-medium text-paper">{m.name}</span>
                  <span
                    className={
                      m.status === "In preview"
                        ? "shrink-0 rounded-sm border border-blue/40 bg-blue/10 px-2.5 py-1 font-display text-xs font-bold uppercase tracking-wider text-blue"
                        : "shrink-0 rounded-sm border border-dashed border-mist/40 px-2.5 py-1 font-display text-xs font-bold uppercase tracking-wider text-mist"
                    }
                  >
                    {m.status}
                  </span>
                </li>
              ))}
            </ul>
          </Reveal>
        </Container>
      </section>

      <section className="py-16 sm:py-24">
        <Container>
          <Reveal>
            <div className="flex flex-col gap-8 rounded-lg border border-purple/30 bg-panel p-6 sm:p-10 md:flex-row md:items-center md:justify-between">
              <div className="max-w-xl">
                <h2 className="font-display text-4xl leading-[0.95] font-extrabold uppercase sm:text-5xl">Stay in the loop</h2>
                <p className="mt-4 text-base leading-relaxed text-mist">
                  Follow the community for livestreams and announcements on our official channels.
                </p>
              </div>
              <div className="flex w-full flex-col gap-3 sm:flex-row md:w-auto md:flex-col">
                <KickButton label="Watch on Kick" className="w-full" />
                <InstagramButton className="w-full" />
              </div>
            </div>
          </Reveal>
          <p className="mt-8 text-sm text-muted">
            Want to get involved?{" "}
            <Link href="/contact" className="inline-flex min-h-11 items-center py-3 font-semibold text-blue underline-offset-4 hover:underline">
              See contact options
            </Link>{" "}
            · Platform: {siteConfig.name}
          </p>
        </Container>
      </section>
    </>
  );
}
