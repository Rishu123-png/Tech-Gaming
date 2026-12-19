import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/ui/PlaceholderPage";

export const metadata: Metadata = {
  title: "Terms & Conditions",
};

export default function TermsPage() {
  return (
    <PlaceholderPage
      eyebrow="Legal"
      title="Terms & conditions"
      description="The terms governing use of the TECH GAMER platform and participation in tournaments."
      note="Final terms have not been published yet. This placeholder is not legal text and must be replaced before launch."
    />
  );
}
