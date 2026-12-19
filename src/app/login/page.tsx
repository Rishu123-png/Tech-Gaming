import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { LoginForm } from "@/components/auth/forms";
import { getPlayerState } from "@/lib/auth/state";
import { safeNextPath } from "@/lib/auth/redirect";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const metadata: Metadata = {
  title: "Log in",
  robots: { index: false, follow: false },
};

const NOTICES: Record<string, string> = {
  link_invalid: "That link has expired or was already used. Log in, or request a new one.",
  not_configured: "Account services are not connected yet.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const params = await searchParams;
  const next = safeNextPath(params.next, "/dashboard");

  if (isSupabaseConfigured()) {
    const state = await getPlayerState();
    if (state.status === "ready") redirect(next);
    if (state.status === "onboarding") redirect("/onboarding");
    if (state.status === "unverified") redirect("/verify-email");
  }

  const notice = !isSupabaseConfigured() ? NOTICES.not_configured : params.error ? NOTICES[params.error] : undefined;

  return (
    <AuthShell
      eyebrow="Player account"
      title="Log in"
      description="Sign in to see your Player ID, keep your profile up to date and manage your squad and registrations once tournaments open."
    >
      <LoginForm next={next} notice={notice} />
    </AuthShell>
  );
}
