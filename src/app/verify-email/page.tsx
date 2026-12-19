import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MailCheck } from "lucide-react";
import Link from "next/link";
import { AuthShell } from "@/components/auth/AuthShell";
import { ResendVerificationForm } from "@/components/auth/forms";
import { getPlayerState } from "@/lib/auth/state";
import { emailSchema } from "@/lib/account/validation";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const metadata: Metadata = {
  title: "Verify your email",
  robots: { index: false, follow: false },
};

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const params = await searchParams;
  const parsed = emailSchema.safeParse(params.email ?? "");
  const email = parsed.success ? parsed.data : "";

  if (isSupabaseConfigured()) {
    const state = await getPlayerState();
    if (state.status === "ready") redirect("/dashboard");
    if (state.status === "onboarding") redirect("/onboarding");
  }

  return (
    <AuthShell
      eyebrow="Email verification"
      title="Check your inbox"
      description={
        email
          ? `We sent a verification link to ${email}. Open it on this device to activate your account.`
          : "We sent a verification link to your email address. Open it to activate your account."
      }
      aside={
        <div className="flex gap-4 rounded-lg border border-line bg-panel p-5">
          <MailCheck aria-hidden className="mt-0.5 size-6 shrink-0 text-blue" />
          <div className="text-[15px] leading-relaxed text-mist">
            <p className="font-semibold text-paper">Did not get it?</p>
            <p className="mt-1">Check your spam or promotions folder. Links expire after a short time, so request a new one if needed.</p>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-6">
        <div>
          <h2 className="font-display text-2xl font-bold uppercase">Resend the email</h2>
          <p className="mt-2 text-[15px] text-mist">Use the address you signed up with.</p>
        </div>
        <ResendVerificationForm email={email} />
        <p className="text-center text-[15px] text-mist">
          Already verified?{" "}
          <Link href="/login" className="font-semibold text-blue hover:text-paper">
            Log in
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}
