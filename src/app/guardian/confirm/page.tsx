import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { GuardianConfirmForm } from "@/components/auth/GuardianConfirmForm";

/** Parent or guardian confirmation page. Not indexed. No referrer is sent, so the token does not leak in outbound links. */
export const metadata: Metadata = {
  title: "Confirm guardian consent",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function GuardianConfirmPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";

  return (
    <AuthShell
      eyebrow="Parent or guardian"
      title="Confirm consent"
      description="A player under 18 has asked to create a TECH GAMER account using your email address."
    >
      {token ? (
        <GuardianConfirmForm token={token} />
      ) : (
        <p className="text-[15px] leading-relaxed text-mist">
          This link is incomplete. Open the link from the email again, or ask the player to contact TECH GAMER support.
        </p>
      )}
    </AuthShell>
  );
}
