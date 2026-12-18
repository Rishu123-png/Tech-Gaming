import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/ui/PlaceholderPage";

export const metadata: Metadata = {
  title: "About",
  description: "About TECH GAMER, a Free Fire tournament and esports platform.",
};

export default function AboutPage() {
  return (
    <PlaceholderPage
      eyebrow="About"
      title="About TECH GAMER"
      description="TECH GAMER is a Free Fire tournament and esports platform built for Solo and Squad competition, with free entry and a transparent leaderboard."
      note="The full organisation story and team details will be added once they are confirmed."
    />
  );
}
