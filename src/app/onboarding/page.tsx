import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { OnboardingForm } from "@/components/auth/forms";
import { getPlayerState } from "@/lib/auth/state";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getLegalReadiness } from "@/lib/account/legal";
import { LegalPaused } from "@/components/auth/LegalPaused";
import { LEGAL_NOT_READY_MESSAGES } from "@/lib/auth/messages";

export const metadata: Metadata = {
  title: "Complete your account",
  robots: { index: false, follow: false },
};

/**
 * Finishes onboarding for accounts created without email/password signup data
 * (for example, Google sign-in). Acceptance is recorded by the database function.
 */
export default async function OnboardingPage() {
  const state = await getPlayerState();
  if (state.status === "signed-out" || state.status === "not-configured") redirect("/login?next=/onboarding");
  if (state.status === "unverified") redirect("/verify-email");
  if (state.status === "ready") redirect("/dashboard");

  let suggestedName = "";
  if (state.status === "onboarding") {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getUser();
    const meta = (data.user?.user_metadata ?? {}) as { full_name?: string; name?: string };
    suggestedName = (meta.full_name ?? meta.name ?? "").replace(/[^A-Za-z0-9 ._-]/g, "").trim().slice(0, 32);
  }

  if (state.status === "suspended") {
    return (
      <AuthShell eyebrow="Account status" title="Account suspended" description="This account cannot be used right now. Contact TECH GAMER support for help.">
        <p className="text-[15px] text-mist">Your Player ID is {state.profile.public_id}.</p>
      </AuthShell>
    );
  }

  // An applicant under 18 who already asked for a guardian is told where that request stands, before the form.
  let guardianWaiting: string | null = null;
  if (state.status === "onboarding") {
    const supabase = await createSupabaseServerClient();
    const { data: info } = await supabase.rpc("my_guardian_request_info");
    const req = info as { status?: string; masked_email?: string } | null;
    if (req?.status === "pending" && req.masked_email) {
      // Resends are allowed about 10 minutes after the last email. The database enforces that and says so if it is too soon.
      guardianWaiting =
        `We have emailed ${req.masked_email}. Ask your parent or guardian to open the link. ` +
        "To correct the address or send the email again, enter the address below.";
    }
  }

  let legalPaused: string | null = null;
  if (state.status === "onboarding") {
    const legal = await getLegalReadiness();
    if (!legal.ready && legal.reason !== "not-configured") legalPaused = LEGAL_NOT_READY_MESSAGES[legal.reason];
  }

  return (
    <AuthShell
      eyebrow="Final step"
      title="Set up your player account"
      description="Confirm your player details and accept the terms. You only need to do this once."
    >
      {state.status === "onboarding" && legalPaused ? (
        <LegalPaused message={legalPaused} />
      ) : state.status === "onboarding" ? (
        <>
          {guardianWaiting ? <p className="rounded-md border border-line bg-ink/60 p-4 text-[15px] leading-relaxed text-mist">{guardianWaiting}</p> : null}
          <OnboardingForm suggestedName={suggestedName} />
        </>
      ) : (
        <p className="text-[15px] text-mist">We could not load your account. Please try again shortly.</p>
      )}
    </AuthShell>
  );
}
