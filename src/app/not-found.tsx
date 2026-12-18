import Link from "next/link";
import { ButtonLink } from "@/components/ui/Button";
import { Container } from "@/components/ui/Container";

export default function NotFound() {
  return (
    <section className="relative overflow-hidden py-24 sm:py-32">
      <div aria-hidden className="absolute inset-0 bg-grid opacity-50 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
      <Container className="relative flex flex-col items-start gap-6">
        <p className="font-display text-sm font-bold uppercase tracking-[0.22em] text-blue">Error 404</p>
        <h1 className="font-display text-6xl leading-[0.9] font-extrabold uppercase sm:text-8xl">Off the map</h1>
        <p className="max-w-md text-lg text-mist">This page doesn&apos;t exist, or it has moved. Head back to the arena.</p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <ButtonLink href="/">Back to home</ButtonLink>
          <Link href="/tournaments" className="inline-flex min-h-12 items-center font-display text-lg font-bold uppercase text-blue hover:text-paper">
            Browse tournaments
          </Link>
        </div>
      </Container>
    </section>
  );
}
