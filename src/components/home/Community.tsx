import { Radio, ArrowRight } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { Container } from "@/components/ui/Container";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { InstagramButton, InstagramQr, KickButton } from "@/components/social/SocialButtons";
import { InstagramGlyph } from "@/components/social/SocialIcons";
import { siteConfig } from "@/lib/site";

export function Community() {
  const { instagram, kick } = siteConfig.social;
  return (
    <section id="community" className="scroll-mt-20 py-16 sm:py-24">
      <Container>
        <SectionHeader
          eyebrow="Community"
          title="Watch. Follow. Join."
          description="Catch live matches, follow announcements and meet the players climbing the ranks with you."
        />

        <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-[1fr_1fr_1.15fr] lg:gap-6">
          <article className="card-interactive flex flex-col rounded-lg border border-line bg-panel p-6 sm:p-7">
            <span className="flex size-12 items-center justify-center rounded-md bg-live/10 text-live">
              <Radio aria-hidden className="size-6" />
            </span>
            <h3 className="mt-6 font-display text-3xl font-extrabold uppercase">Kick livestream</h3>
            <p className="mt-3 flex-1 text-sm leading-relaxed text-mist">
              Live tournament broadcasts and match commentary, streamed on the official TECH GAMER channel.
            </p>
            <p className="mt-5 font-display text-sm font-bold uppercase tracking-wider text-muted">kick.com/{kick.handle}</p>
            <KickButton className="mt-4 w-full" />
          </article>

          <article className="card-interactive flex flex-col rounded-lg border border-line bg-panel p-6 sm:p-7">
            <span className="flex size-12 items-center justify-center rounded-md bg-purple/10 text-purple-soft">
              <InstagramGlyph className="size-6" />
            </span>
            <h3 className="mt-6 font-display text-3xl font-extrabold uppercase">Instagram</h3>
            <p className="mt-3 text-sm leading-relaxed text-mist">
              Results, highlights and registration announcements for every event.
            </p>
            <InstagramQr className="mt-6" />
            <p className="mt-5 font-display text-sm font-bold uppercase tracking-wider text-muted">{instagram.handle}</p>
            <InstagramButton className="mt-4 w-full" />
          </article>

          <div className="relative flex flex-col justify-between overflow-hidden rounded-lg border border-purple/30 bg-panel p-6 sm:p-8 md:col-span-2 lg:col-span-1">
            <div aria-hidden className="absolute -right-20 -top-20 size-64 rounded-full bg-purple/20 blur-3xl" />
            <div className="relative">
              <p className="font-display text-sm font-bold uppercase tracking-[0.2em] text-blue">Join the squad</p>
              <h3 className="mt-3 font-display text-4xl leading-[0.95] font-extrabold uppercase sm:text-5xl">
                Your next match starts with one account.
              </h3>
              <p className="mt-4 max-w-md text-base leading-relaxed text-mist">
                Create a free TECH GAMER account, complete your player profile and get ready for your first Solo or Squad
                tournament.
              </p>
            </div>
            <div className="relative mt-8 flex flex-wrap gap-3">
              <ButtonLink
                href="/signup"
                size="lg"
                className="w-full sm:w-auto"
                icon={<ArrowRight aria-hidden className="size-5" />}
              >
                Sign Up Free
              </ButtonLink>
              <ButtonLink href="/tournaments" variant="secondary" size="lg" className="w-full sm:w-auto">
                Browse tournaments
              </ButtonLink>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
