import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/ui/PlaceholderPage";

export const metadata: Metadata = {
  title: "Contact",
};

export default function ContactPage() {
  return (
    <PlaceholderPage
      eyebrow="Contact"
      title="Get in touch"
      description="Questions about tournaments, registration or partnerships will be answered through the official channels listed here."
      note="Official contact channels have not been confirmed yet, so no contact details are shown."
    />
  );
}
