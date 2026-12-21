import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getPlayerState } from "@/lib/auth/state";
import { roleHomePath } from "@/lib/auth/roles";
import { signOutAction } from "@/app/actions/auth";
import { Container } from "@/components/ui/Container";
import { ButtonLink, buttonClasses } from "@/components/ui/Button";
import { DashboardNav } from "@/components/dashboard/DashboardNav";
import { PlayerIdBadge, StatusPill } from "@/components/dashboard/Panel";

export const metadata: Metadata = {
  title: { default: "Player dashboard", template: "%s | TECH GAMER" },
  robots: { index: false, follow: false },
};

/**
 * Authoritative access control for every /dashboard route.
 * The proxy is a fast gate. This layout checks the verified user, email verification,
 * onboarding and account status before any private data is rendered.
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const state = await getPlayerState();

  if (state.status === "signed-out") redirect("/login?next=/dashboard");
  if (state.status === "unverified") redirect("/verify-email");
  if (state.status === "onboarding") redirect("/onboarding");

  if (state.status === "not-configured") {
    return (
      <Notice
        title="Accounts are not connected yet"
        body="The player dashboard needs the Supabase project to be configured. The site owner needs to add the environment variables described in the setup guide."
      />
    );
  }
  if (state.status === "profile-missing" || state.status === "unavailable") {
    return (
      <Notice
        title="We could not load your account"
        body="Something went wrong while loading your details. Refresh the page in a moment. If it keeps happening, contact TECH GAMER support."
      />
    );
  }
  if (state.status === "suspended") {
    return (
      <Notice
        title="Account suspended"
        body="This account cannot be used right now. Contact TECH GAMER support for help."
        footer={<span className="text-sm text-muted">Player ID {state.profile.public_id}</span>}
      />
    );
  }

  const { profile } = state;
  // Organisers and the Master Admin have their own dashboards. Their player page is not shown (Phase 3).
  if (profile.role !== "player") {
    const home = roleHomePath(profile.role);
    if (!home) {
      return <Notice title="We could not load your account" body="Something went wrong while loading your details. Contact TECH GAMER support." />;
    }
    redirect(home);
  }
  const displayName = profile.player_name ?? "Player";

  return (
    <>
      <section className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="absolute inset-0 bg-grid opacity-40 [mask-image:linear-gradient(to_bottom,black,transparent_90%)]" />
        <Container className="relative pt-10 pb-6 sm:pt-12">
          <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0">
              <p className="font-display text-sm font-bold uppercase tracking-[0.22em] text-blue">Player dashboard</p>
              <p className="mt-2 font-display text-3xl font-extrabold uppercase leading-none break-words [overflow-wrap:anywhere] sm:text-4xl">
                {displayName}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <PlayerIdBadge publicId={profile.public_id} />
                <StatusPill tone="blue">Email verified</StatusPill>
              </div>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row md:flex-col lg:flex-row">
              <ButtonLink href="/tournaments" variant="secondary">
                Browse tournaments
              </ButtonLink>
              <form action={signOutAction}>
                <button type="submit" className={buttonClasses("ghost", "md", "w-full sm:w-auto")}>
                  Log out
                </button>
              </form>
            </div>
          </div>
        </Container>
        <Container className="relative">
          <DashboardNav />
        </Container>
      </section>
      <Container className="py-10 sm:py-12">{children}</Container>
    </>
  );
}

function Notice({ title, body, footer }: { title: string; body: string; footer?: React.ReactNode }) {
  return (
    <section className="border-b border-line">
      <Container className="py-16 sm:py-24">
        <div className="max-w-2xl rounded-lg border border-line bg-panel p-6 sm:p-8">
          <h1 className="font-display text-4xl font-extrabold uppercase sm:text-5xl">{title}</h1>
          <p className="mt-4 text-base leading-relaxed text-mist">{body}</p>
          {footer ? <div className="mt-4">{footer}</div> : null}
        </div>
      </Container>
    </section>
  );
}
