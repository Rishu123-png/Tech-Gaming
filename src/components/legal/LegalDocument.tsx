import { Construction } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { ButtonLink } from "@/components/ui/Button";
import { parseLegalBlocks, parseLegalInline, type LegalInline } from "@/lib/legal/markdown";

function Inline({ segments }: { segments: LegalInline[] }) {
  return (
    <>
      {segments.map((s, i) => {
        if (s.kind === "strong") return <strong key={i} className="font-semibold text-paper">{s.text}</strong>;
        if (s.kind === "link")
          return (
            <a key={i} href={s.href} className="font-semibold text-blue underline-offset-4 hover:underline">
              {s.text}
            </a>
          );
        return <span key={i}>{s.text}</span>;
      })}
    </>
  );
}

/**
 * Renders a legal document from its markdown source. The note states the document's status honestly:
 * the text is shown, but account creation stays closed until the database marks this version published.
 */
export function LegalDocument({
  eyebrow,
  title,
  source,
  statusNote,
}: {
  eyebrow: string;
  title: string;
  source: string;
  statusNote: string;
}) {
  const blocks = parseLegalBlocks(source);
  return (
    <section className="relative overflow-hidden border-b border-line">
      <div aria-hidden className="absolute inset-0 bg-grid opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
      <Container className="relative py-16 sm:py-24">
        <p className="font-display text-sm font-bold uppercase tracking-[0.22em] text-blue">{eyebrow}</p>
        <h1 className="mt-3 font-display text-5xl leading-[0.92] font-extrabold uppercase sm:text-7xl">{title}</h1>

        <div className="mt-8 flex max-w-3xl gap-4 rounded-lg border border-line bg-panel p-5 sm:p-6">
          <Construction aria-hidden className="mt-0.5 size-5 shrink-0 text-purple-soft" />
          <p className="text-sm leading-relaxed text-mist sm:text-base">{statusNote}</p>
        </div>

        <article className="mt-10 max-w-3xl space-y-5 text-[15px] leading-relaxed text-mist sm:text-base">
          {blocks.map((block, i) => {
            if (block.kind === "h2")
              return (
                <h2 key={i} className="mt-10 font-display text-2xl font-extrabold text-paper uppercase first:mt-0">
                  {block.text}
                </h2>
              );
            if (block.kind === "h3")
              return (
                <h3 key={i} className="mt-6 font-display text-lg font-bold text-paper">
                  {block.text}
                </h3>
              );
            if (block.kind === "ul")
              return (
                <ul key={i} className="list-disc space-y-2 pl-6">
                  {block.items.map((item, j) => (
                    <li key={j}>
                      <Inline segments={parseLegalInline(item)} />
                    </li>
                  ))}
                </ul>
              );
            return (
              <p key={i}>
                <Inline segments={parseLegalInline(block.text)} />
              </p>
            );
          })}
        </article>

        <div className="mt-12">
          <ButtonLink href="/" variant="secondary">
            Back to home
          </ButtonLink>
        </div>
      </Container>
    </section>
  );
}
