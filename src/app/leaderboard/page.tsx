import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/ui/PlaceholderPage";
import { Container } from "@/components/ui/Container";
import { LeaderboardTable } from "@/components/leaderboard/LeaderboardTable";
import { demoLeaderboard } from "@/data/demo";

export const metadata: Metadata = {
  title: "Leaderboard",
  description: "TECH GAMER leaderboard: ranks, matches, points and position movement.",
};

export default function LeaderboardPage() {
  return (
    <PlaceholderPage
      eyebrow="Leaderboard"
      title="Standings"
      description="Automatic leaderboards will rank every player and squad by points earned across all official matches."
      note="The table below is demonstration data. Automatic ranking is part of a later milestone."
    >
      <Container className="p-0">
        <LeaderboardTable entries={demoLeaderboard} />
      </Container>
    </PlaceholderPage>
  );
}
