import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/ui/PlaceholderPage";
import { Container } from "@/components/ui/Container";
import { DemoBadge } from "@/components/ui/Badge";
import { TournamentCard } from "@/components/tournaments/TournamentCard";
import { demoTournaments } from "@/data/demo";

export const metadata: Metadata = {
  title: "Tournaments",
  description: "Browse upcoming, live and completed TECH GAMER Free Fire tournaments.",
};

export default function TournamentsPage() {
  return (
    <PlaceholderPage
      eyebrow="Tournaments"
      title="Tournament hub"
      description="Upcoming, live and completed Solo and Squad tournaments will be listed here with full details, schedules and results."
      note="Showing demonstration listings only. Live tournament data, registration and public tournament pages are part of a later milestone."
    >
      <Container className="p-0">
        <div className="mb-6 flex items-center justify-between gap-4">
          <p className="font-display text-xl font-bold uppercase tracking-wide">Sample listings</p>
          <DemoBadge />
        </div>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {demoTournaments.map((t) => (
            <TournamentCard key={t.id} tournament={t} />
          ))}
        </div>
      </Container>
    </PlaceholderPage>
  );
}
