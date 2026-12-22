import type { Metadata } from "next";
import { LegalDocument } from "@/components/legal/LegalDocument";
import { TERMS_MARKDOWN } from "@/content/legal/terms";

export const metadata: Metadata = {
  title: "Terms & Conditions",
};

export default function TermsPage() {
  return (
    <LegalDocument
      eyebrow="Legal"
      title="Terms & conditions"
      source={TERMS_MARKDOWN}
      statusNote="Owner-supplied draft. Account creation opens only after this version is formally published on the platform. Until then, no one can accept these Terms through sign-up."
    />
  );
}
