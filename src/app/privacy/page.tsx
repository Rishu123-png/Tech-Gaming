import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/ui/PlaceholderPage";

export const metadata: Metadata = {
  title: "Privacy Policy",
};

export default function PrivacyPage() {
  return (
    <PlaceholderPage
      eyebrow="Legal"
      title="Privacy policy"
      description="How TECH GAMER collects, uses and protects player information."
      note="The privacy policy is pending. This placeholder is not legal text and must be replaced before any player data is collected."
    />
  );
}
