import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { ButtonLink } from "@/components/ui/Button";
import { FormatBadge, StatusBadge } from "@/components/ui/Badge";
import { ErrorPanel, InfoNote, TournamentFacts } from "@/components/registration/display";
import { getPublicTournament } from "@/lib/registration/queries";
import { formatLabel, SLOTS_NOT_PUBLISHED } from "@/lib/registration/rules";
import { uuidSchema } from "@/lib/registration/schemas";

type Params = Promise<{ id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return { title: "Tournament not found" };
  const result = await getPublicTournament(id);
  if (!result.ok || !result.data) return { title: "Tournament" };
  return { title: result.data.title, description: `${formatLabel(result.data.format)} tournament on TECH GAMER.` };
}

/** Real tournament detail. Unknown, draft and demo IDs all return the real 404 page. */
export default async function TournamentDetailPage({ params }: { params: Params }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();

  const result = await getPublicTournament(id);
  if (!result.ok) {
    return (
      <Container className="py-16 sm:py-24">
        <ErrorPanel title="We couldn't load this tournament" body="Refresh the page in a moment. If it keeps happening, contact TECH GAMER support." />
      </Container>
    );
  }
  if (!result.data) notFound();
  const t = result.data;

  return (
    <>
      <section className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="absolute inset-0 bg-grid opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
        <Container className="relative py-14 sm:py-20">
          <nav aria-label="Breadcrumb" className="text-sm text-muted">
            <Link href="/tournaments" className="hover:text-paper">
              Tournaments
            </Link>
            <span aria-hidden className="mx-2">/</span>
            <span className="text-mist">{t.title}</span>
          </nav>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <FormatBadge format={formatLabel(t.format)} />
            <StatusBadge status={t.status} />
          </div>
          <h1 className="mt-5 max-w-3xl font-display text-5xl leading-[0.92] font-extrabold uppercase [overflow-wrap:anywhere] sm:text-7xl">{t.title}</h1>
        </Container>
      </section>

      <section className="py-12 sm:py-16">
        <Container className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <div className="flex flex-col gap-8">
            <div className="rounded-lg border border-line bg-panel p-5 shadow-card sm:p-6">
              <h2 className="font-display text-2xl font-bold uppercase">Details</h2>
              <div className="mt-5">
                <TournamentFacts startsAt={t.starts_at} deadline={t.registration_deadline} format={t.format} />
              </div>
            </div>

            <div className="rounded-lg border border-line bg-panel p-5 shadow-card sm:p-6">
              <h2 className="font-display text-2xl font-bold uppercase">How to enter</h2>
              {t.format === "solo" ? (
                <p className="mt-4 text-[15px] leading-relaxed text-mist">
                  Solo entries are made by the player. Sign in, complete your profile, and register from your dashboard before the deadline.
                </p>
              ) : (
                <p className="mt-4 text-[15px] leading-relaxed text-mist">
                  Squads have exactly four players. The squad leader registers the team from the dashboard once every member has agreed. Each player can enter this tournament only once.
                </p>
              )}
              <p className="mt-4 text-sm text-muted">Slots: {SLOTS_NOT_PUBLISHED}</p>
            </div>
          </div>

          <aside aria-label="Registration" className="flex flex-col gap-4">
            {t.status === "cancelled" ? (
              <InfoNote>This tournament has been cancelled. Registration is not available.</InfoNote>
            ) : t.status !== "upcoming" ? (
              <InfoNote>Registration is closed because this tournament is {t.status === "live" ? "live" : "completed"}.</InfoNote>
            ) : (
              <InfoNote>Registration and withdrawal are handled in your dashboard. Withdrawal is permanent.</InfoNote>
            )}
            <ButtonLink href="/dashboard/registrations" variant="primary" className="w-full" icon={<ArrowRight aria-hidden className="size-4" />}>
              Go to my registrations
            </ButtonLink>
            <ButtonLink href="/tournaments" variant="secondary" className="w-full">
              Back to tournaments
            </ButtonLink>
          </aside>
        </Container>
      </section>
    </>
  );
}

