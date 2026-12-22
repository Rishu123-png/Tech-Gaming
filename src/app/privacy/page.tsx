import type { Metadata } from "next";
import { LegalDocument } from "@/components/legal/LegalDocument";
import { PRIVACY_MARKDOWN } from "@/content/legal/privacy";

export const metadata: Metadata = {
  title: "Privacy Policy",
};

export default function PrivacyPage() {
  return (
    <LegalDocument
      eyebrow="Legal"
      title="Privacy policy"
      source={PRIVACY_MARKDOWN}
      statusNote="Owner-supplied draft. Account creation is not open yet. It opens only after this version is formally published and the under-18 guardian-consent safeguard is in place."
    />
  );
}
