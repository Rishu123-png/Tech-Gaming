import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/ui/PlaceholderPage";

export const metadata: Metadata = {
  title: "Tournament Rules",
  description: "Tournament rules and fair-play guidelines for TECH GAMER events.",
};

export default function RulesPage() {
  return (
    <PlaceholderPage
      eyebrow="Tournament rules"
      title="Rules & fair play"
      description="The official rulebook for Solo and Squad tournaments, covering eligibility, match format, scoring and conduct, will be published here."
      note="Full rules are pending confirmation from TECH GAMER organisers. Nothing on this page is an official rule yet."
    />
  );
}
