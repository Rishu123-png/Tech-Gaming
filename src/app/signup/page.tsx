import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AuthShell } from "@/components/auth/AuthShell";
import { SignUpForm } from "@/components/auth/forms";
import { getPlayerState } from "@/lib/auth/state";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const metadata: Metadata = {
  title: "Sign Up",
  robots: { index: false, follow: false },
};

export default async function SignupPage() {
  await connection();
  if (isSupabaseConfigured()) {
    const state = await getPlayerState();
    if (state.status === "ready") redirect("/dashboard");
    if (state.status === "onboarding") redirect("/onboarding");
    if (state.status === "unverified") redirect("/verify-email");
  }

  return (
    <AuthShell
      eyebrow="Join TECH GAMER"
      title="Create account"
      description="Free to join. Create your account, verify your email and get a permanent TG Player ID for Solo and Squad tournaments."
      aside={
        <ul className="grid gap-3 text-[15px] text-mist sm:grid-cols-3">
          <li className="rounded-md border border-line bg-panel/60 px-4 py-3">
            <span className="block font-display text-sm font-bold uppercase tracking-wider text-blue">01</span>
            Create your account
          </li>
          <li className="rounded-md border border-line bg-panel/60 px-4 py-3">
            <span className="block font-display text-sm font-bold uppercase tracking-wider text-blue">02</span>
            Verify your email
          </li>
          <li className="rounded-md border border-line bg-panel/60 px-4 py-3">
            <span className="block font-display text-sm font-bold uppercase tracking-wider text-blue">03</span>
            Complete your profile
          </li>
        </ul>
      }
    >
      <SignUpForm />
    </AuthShell>
  );
}
