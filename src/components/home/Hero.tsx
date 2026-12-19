import Image from "next/image";
import { ArrowRight, Check, Radio, UserPlus } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { Container } from "@/components/ui/Container";

const proof = ["Solo & Squad formats", "Free entry at launch", "Squad leaders register four players"];

export function Hero() {
  return (
    <section className="relative isolate flex min-h-[calc(100svh-4rem)] flex-col overflow-hidden border-b border-line md:min-h-[calc(100svh-72px)]">
      <div aria-hidden className="absolute inset-0 -z-10 overflow-hidden">
        <Image
          src="/images/hero-arena.jpg"
          alt=""
          fill
          priority
          sizes="100vw"
          className="object-cover object-[62%_center] animate-slow-zoom"
        />
        <div className="hero-scrim absolute inset-0" />
        <div className="absolute inset-0 bg-grid opacity-40 [mask-image:radial-gradient(ellipse_at_30%_40%,black,transparent_70%)]" />
        {/* Ambient light: two slow, transform-only drifts. Disabled under reduced motion. */}
        <div className="pointer-events-none absolute -left-32 top-1/4 size-[30rem] rounded-full bg-purple/20 blur-[110px] animate-ambient-a" />
        <div className="pointer-events-none absolute -right-24 bottom-10 size-[26rem] rounded-full bg-blue/15 blur-[110px] animate-ambient-b" />
      </div>

      <Container className="flex flex-1 flex-col justify-end pt-16 pb-10 sm:pb-14 md:justify-center md:py-24">
        <div className="max-w-3xl">
          <p className="animate-fade-up inline-flex items-center gap-2.5 rounded-sm border border-line-strong bg-ink/60 px-3 py-1.5 font-display text-sm font-bold uppercase tracking-[0.18em] text-mist">
            <Radio aria-hidden className="size-4 text-live" />
            Free Fire tournament platform
          </p>

          <h1 className="animate-fade-up mt-6 font-display text-[clamp(3.5rem,11vw,9.5rem)] leading-[0.86] font-extrabold uppercase [animation-delay:100ms]">
            <span className="block">Play.</span>
            <span className="block">Compete.</span>
            <span className="block bg-gradient-to-r from-paper via-purple-soft to-blue bg-clip-text text-transparent">
              Dominate.
            </span>
          </h1>

          <p className="animate-fade-up mt-6 max-w-xl text-lg leading-relaxed text-paper/85 [animation-delay:200ms] sm:text-xl">
            Your arena. Your competition. Your journey.
          </p>

          <div className="animate-fade-up mt-9 flex flex-col gap-3 [animation-delay:300ms] sm:flex-row sm:items-center">
            <ButtonLink
              href="/tournaments"
              size="lg"
              className="w-full shadow-glow-purple sm:w-auto"
              icon={<ArrowRight aria-hidden className="size-5 transition-transform duration-200 group-hover:translate-x-1" />}
            >
              Explore Tournaments
            </ButtonLink>
            <ButtonLink
              href="/signup"
              variant="secondary"
              size="lg"
              className="w-full bg-ink/60 sm:w-auto"
              icon={<UserPlus aria-hidden className="size-5" />}
            >
              Join TECH GAMER
            </ButtonLink>
          </div>
        </div>

        <ul className="animate-fade-up mt-10 grid grid-cols-1 gap-3 border-t border-line/80 pt-6 [animation-delay:420ms] sm:grid-cols-3 md:mt-14 md:gap-6">
          {proof.map((item) => (
            <li key={item} className="flex items-center gap-2.5 text-sm font-medium text-paper/90 sm:text-base">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-blue/15 text-blue">
                <Check aria-hidden className="size-3.5" strokeWidth={3} />
              </span>
              {item}
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
