import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { AuthShell } from "@/components/auth/AuthShell";
import { ResetPasswordForm } from "@/components/auth/forms";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { buttonClasses } from "@/components/ui/Button";

export const metadata: Metadata = {
  title: "Choose a new password",
  robots: { index: false, follow: false },
};

export default async function ResetPasswordPage() {
  await connection();
  // The recovery link signs the browser in for a short time. Without that session the form cannot save.
  let hasRecoverySession = false;
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getUser();
    hasRecoverySession = Boolean(data.user);
  }

  return (
    <AuthShell
      eyebrow="Account recovery"
      title="Choose a new password"
      description="Pick a new password for your TECH GAMER account. You will stay signed in on this device after saving."
    >
      {hasRecoverySession ? (
        <ResetPasswordForm />
      ) : (
        <div className="flex flex-col gap-6">
          <p role="alert" className="text-[15px] leading-relaxed text-mist">
            This password reset link has expired or was already used. Request a new link to continue.
          </p>
          <Link href="/forgot-password" className={buttonClasses("primary", "lg", "w-full")}>
            Request a new link
          </Link>
        </div>
      )}
    </AuthShell>
  );
}
