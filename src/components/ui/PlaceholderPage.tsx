import { Construction } from "lucide-react";
import { Container } from "./Container";
import { ButtonLink } from "./Button";

export function PlaceholderPage({
  eyebrow,
  title,
  description,
  note,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  note: string;
  children?: React.ReactNode;
}) {
  return (
    <section className="relative overflow-hidden border-b border-line">
      <div aria-hidden className="absolute inset-0 bg-grid opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
      <Container className="relative py-16 sm:py-24">
        <p className="animate-fade-up font-display text-sm font-bold uppercase tracking-[0.22em] text-blue">{eyebrow}</p>
        <h1 className="animate-fade-up mt-3 font-display text-5xl leading-[0.92] font-extrabold uppercase [animation-delay:80ms] sm:text-7xl">
          {title}
        </h1>
        <p className="animate-fade-up mt-5 max-w-2xl text-base leading-relaxed text-mist [animation-delay:160ms] sm:text-lg">
          {description}
        </p>
        <div className="animate-fade-up mt-10 flex max-w-2xl gap-4 rounded-lg border border-line bg-panel p-5 [animation-delay:240ms] sm:p-6">
          <Construction aria-hidden className="mt-0.5 size-5 shrink-0 text-purple-soft" />
          <p className="text-sm leading-relaxed text-mist sm:text-base">{note}</p>
        </div>
        <div className="mt-8">
          <ButtonLink href="/" variant="secondary">
            Back to home
          </ButtonLink>
        </div>
        {children ? <div className="mt-16">{children}</div> : null}
      </Container>
    </section>
  );
}
