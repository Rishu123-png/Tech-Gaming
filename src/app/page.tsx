import type { Metadata } from "next";
import { Hero } from "@/components/home/Hero";
import { LeaderboardPreview } from "@/components/home/LeaderboardPreview";
import { HowItWorks } from "@/components/home/HowItWorks";
import { Community } from "@/components/home/Community";
import { Reveal } from "@/components/motion/Reveal";

// The home page shows live standings. Revalidate every 60 seconds so a build never freezes them.
export const revalidate = 60;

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
