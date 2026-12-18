import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/ui/PlaceholderPage";

export const metadata: Metadata = {
  title: "Login",
  robots: { index: false, follow: false },
};

export default function LoginPage() {
  return (
    <PlaceholderPage
      eyebrow="Player account"
      title="Login"
      description="Sign in to your TECH GAMER account to register for tournaments, manage your squad and track your performance."
      note="Player authentication is planned for a later milestone. This page is a placeholder and does not accept credentials."
    />
  );
}
