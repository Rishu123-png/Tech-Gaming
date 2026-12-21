import { Container } from "@/components/ui/Container";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { howItWorksSteps } from "@/data/how-it-works";

export function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-20 border-b border-line bg-ink-raised py-16 sm:py-24">
      <Container>
        <SectionHeader
          eyebrow="How it works"
          title="From sign-up to the scoreboard"
          description="Five steps from creating your account to tracking your rank."
        />

        <ol className="mt-12 grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 lg:grid-cols-5">
          {howItWorksSteps.map((step, i) => (
            <li key={step.title} className="flex flex-col gap-5 bg-panel p-6 sm:p-7">
              <span className="font-display text-6xl leading-none font-extrabold tabular-nums text-purple/90">
                {String(i + 1).padStart(2, "0")}
              </span>
              <div>
                <h3 className="font-display text-2xl leading-tight font-bold uppercase">{step.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-mist sm:text-[15px]">{step.description}</p>
              </div>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}
