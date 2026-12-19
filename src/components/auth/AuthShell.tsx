import { Container } from "@/components/ui/Container";

/** Two-column account layout on desktop, stacked on mobile. Matches the public site's grid and panel style. */
export function AuthShell({
  eyebrow,
  title,
  description,
  children,
  aside,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <section className="relative overflow-hidden border-b border-line">
      <div aria-hidden className="absolute inset-0 bg-grid opacity-50 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
      <Container className="relative grid gap-10 py-12 sm:py-16 lg:grid-cols-[minmax(0,1fr)_460px] lg:items-start lg:gap-16 lg:py-24">
        <div className="animate-fade-up">
          <p className="font-display text-sm font-bold uppercase tracking-[0.22em] text-blue">{eyebrow}</p>
          <h1 className="mt-3 font-display text-5xl leading-[0.92] font-extrabold uppercase sm:text-6xl">{title}</h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-mist sm:text-lg">{description}</p>
          {aside ? <div className="mt-8 max-w-xl">{aside}</div> : null}
        </div>
        <div className="animate-fade-up w-full rounded-lg border border-line bg-panel p-5 shadow-card [animation-delay:120ms] sm:p-8">
          {children}
        </div>
      </Container>
    </section>
  );
}
