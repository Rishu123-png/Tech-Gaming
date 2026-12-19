import type { Metadata } from "next";
import Link from "next/link";
import { Check, Clock, Info } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { Accordion } from "@/components/ui/Accordion";
import { ButtonLink } from "@/components/ui/Button";
import { DemoBadge } from "@/components/ui/Badge";
import { faqItems } from "@/data/faq";
import { rulesDraftNotice, rulesSections, type RuleSection } from "@/data/rules";
import { cn } from "@/lib/cn";

export const metadata: Metadata = {
  title: "Rules & FAQ",
  description: "TECH GAMER tournament rules for Solo and Squad play, plus answers to common questions.",
};

const tocItems = [
  ...rulesSections.map((s) => ({ id: s.id, label: s.title })),
  { id: "faq", label: "FAQ" },
];

function RuleBlock({ section, index }: { section: RuleSection; index: number }) {
  return (
    <section id={section.id} aria-labelledby={`${section.id}-heading`} className="scroll-mt-28 border-b border-line pb-14 last:border-b-0">
      <p className="font-display text-sm font-bold uppercase tracking-[0.22em] text-blue">
        Section {String(index + 1).padStart(2, "0")}
      </p>
      <h2 id={`${section.id}-heading`} className="mt-3 font-display text-4xl leading-[0.95] font-extrabold uppercase sm:text-5xl">
        {section.title}
      </h2>
      <p className="mt-4 max-w-2xl text-base leading-relaxed text-mist sm:text-lg">{section.intro}</p>

      <ol className="mt-8 flex flex-col gap-3">
        {section.items.map((item, i) => (
          <li
            key={item.text}
            className="grid grid-cols-[2.5rem_1fr] gap-4 rounded-lg border border-line bg-panel p-4 sm:grid-cols-[3rem_1fr] sm:p-5"
          >
            <span className="flex size-10 items-center justify-center rounded-md bg-ink font-display text-lg font-bold tabular-nums text-purple-soft sm:size-11">
              {String(i + 1).padStart(2, "0")}
            </span>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
              <p className="text-base leading-relaxed text-paper/90">{item.text}</p>
              {item.pending ? (
                <span className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-sm border border-dashed border-mist/40 px-2 py-1 font-display text-xs font-bold uppercase tracking-wider text-mist">
                  <Clock aria-hidden className="size-3" /> To be confirmed
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1.5 self-start text-xs font-semibold uppercase tracking-wider text-blue">
                  <Check aria-hidden className="size-3.5" strokeWidth={3} /> Agreed
                </span>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function RulesPage() {
  return (
    <>
      <section className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="absolute inset-0 bg-grid opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
        <Container className="relative py-14 sm:py-20">
          <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
            <div className="max-w-2xl">
              <p className="animate-fade-up font-display text-sm font-bold uppercase tracking-[0.22em] text-blue">Rules & FAQ</p>
              <h1 className="animate-fade-up mt-3 font-display text-5xl leading-[0.92] font-extrabold uppercase [animation-delay:80ms] sm:text-7xl">
                Play by the rules
              </h1>
              <p className="animate-fade-up mt-5 text-base leading-relaxed text-mist [animation-delay:160ms] sm:text-lg">
                How Solo and Squad tournaments work, what is already agreed, and what organisers will confirm before
                each event.
              </p>
            </div>
            <div className="animate-fade-up [animation-delay:240ms]">
              <DemoBadge />
            </div>
          </div>

          <div className="animate-fade-up mt-10 flex gap-4 rounded-lg border border-line bg-panel p-5 [animation-delay:300ms] sm:p-6">
            <Info aria-hidden className="mt-0.5 size-5 shrink-0 text-blue" />
            <p className="text-sm leading-relaxed text-mist sm:text-base">{rulesDraftNotice}</p>
          </div>
        </Container>
      </section>

      <section className="py-12 sm:py-16">
        <Container className="grid grid-cols-1 gap-10 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-16">
          <nav aria-label="On this page" className="lg:sticky lg:top-28 lg:self-start">
            <p className="mb-3 font-display text-sm font-bold uppercase tracking-[0.2em] text-muted">On this page</p>
            <ul className="flex flex-wrap gap-2 lg:flex-col lg:gap-1">
              {tocItems.map((item) => (
                <li key={item.id}>
                  <Link
                    href={`#${item.id}`}
                    className="inline-flex min-h-11 items-center rounded-md border border-line bg-panel px-4 font-display text-base font-bold uppercase tracking-wide text-mist transition-[color,border-color,background-color] duration-200 hover:border-line-strong hover:bg-panel-raised hover:text-paper lg:border-0 lg:bg-transparent lg:px-3 lg:hover:bg-transparent"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="flex min-w-0 flex-col gap-14">
            {rulesSections.map((section, i) => (
              <RuleBlock key={section.id} section={section} index={i} />
            ))}

            <section id="faq" aria-labelledby="faq-heading" className="scroll-mt-28">
              <p className="font-display text-sm font-bold uppercase tracking-[0.22em] text-blue">Section 04</p>
              <h2 id="faq-heading" className="mt-3 font-display text-4xl leading-[0.95] font-extrabold uppercase sm:text-5xl">
                Frequently asked
              </h2>
              <p className="mt-4 max-w-2xl text-base leading-relaxed text-mist sm:text-lg">
                Tap a question to read the answer.
              </p>
              <div className="mt-8">
                <Accordion items={faqItems} defaultOpenId="entry-fee" />
              </div>
              <div className={cn("mt-10 flex flex-col gap-3 sm:flex-row")}>
                <ButtonLink href="/tournaments" variant="secondary">Browse tournaments</ButtonLink>
                <ButtonLink href="/signup" variant="ghost">Create an account</ButtonLink>
              </div>
            </section>
          </div>
        </Container>
      </section>
    </>
  );
}
