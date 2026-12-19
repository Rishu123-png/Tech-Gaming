import type { Metadata } from "next";
import { Hero } from "@/components/home/Hero";
import { FeaturedTournament } from "@/components/home/FeaturedTournament";
import { TournamentCategories } from "@/components/home/TournamentCategories";
import { LeaderboardPreview } from "@/components/home/LeaderboardPreview";
import { HowItWorks } from "@/components/home/HowItWorks";
import { Community } from "@/components/home/Community";
import { Reveal } from "@/components/motion/Reveal";

export const metadata: Metadata = {
  title: "Free Fire Tournaments & Esports",
  description:
    "Play, compete and dominate. Join free Solo and Squad Free Fire tournaments on TECH GAMER and track your rank on the leaderboard.",
};

export default function HomePage() {
  return (
    <>
      <Hero />
      <Reveal>
        <FeaturedTournament />
      </Reveal>
      <Reveal>
        <TournamentCategories />
      </Reveal>
      <Reveal>
        <LeaderboardPreview />
      </Reveal>
      <Reveal>
        <HowItWorks />
      </Reveal>
      <Reveal>
        <Community />
      </Reveal>
    </>
  );
}
