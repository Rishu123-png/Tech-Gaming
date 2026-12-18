import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/ui/PlaceholderPage";

export const metadata: Metadata = {
  title: "Sign Up",
  robots: { index: false, follow: false },
};

export default function SignupPage() {
  return (
    <PlaceholderPage
      eyebrow="Join TECH GAMER"
      title="Create account"
      description="Create one reusable TECH GAMER account, complete your player profile and register for Solo or Squad tournaments. Entry is free."
      note="Account creation is planned for a later milestone. This page is a placeholder and does not collect personal information."
    />
  );
}
