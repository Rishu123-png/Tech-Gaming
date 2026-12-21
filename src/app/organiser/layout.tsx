import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getOrganiserAccess } from "@/lib/organiser/access";
import { Container } from "@/components/ui/Container";
import { ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/admin/AdminUi";
import { OrganiserNav } from "@/components/organiser/OrganiserNav";

export const metadata: Metadata = {
  title: { default: "Organiser", template: "%s | Organiser | TECH GAMER" },
  robots: { index: false, follow: false },
};

/**
 * Authoritative access control for every /organiser route (Phase 3). The proxy is a fast gate; this layout checks
 * the signed-in profile (role, account status) and the ACTIVE organiser identity in the database. A suspended or
 * removed organiser is refused here, and every write is refused again by RLS and the owner trigger.
 * Platform administration (/admin) is never linked from this area.
 */
export default async function OrganiserLayout({ children }: { children: React.ReactNode }) {
  const access = await getOrganiserAccess();

  if (access.status === "signed-out") redirect("/login?next=/organiser");
  if (access.status === "unverified") redirect("/verify-email");
  if (access.status === "onboarding") redirect("/onboarding");

  if (access.status === "not-configured") {
    return (
      <Container className="py-16">
        <Notice title="Organiser tools are not connected yet" body="The organiser dashboard needs the Supabase project to be configured. The site owner needs to add the environment variables described in the setup guide." />
      </Container>
    );
  }

  if (access.status !== "organiser") {
    return (
      <Container className="py-16">
        <Notice
          title={access.status === "unavailable" ? "We could not load your access" : "Access denied"}
          body={
            access.status === "unavailable"
              ? "Something went wrong while checking your organiser access. Refresh the page in a moment."
              : "This area is for approved TECH GAMER organisers. Organiser access is granted by the Master Admin only."
          }
          footer={
            <div className="flex justify-center">
              <ButtonLink href="/dashboard" variant="secondary">
                Back to my dashboard
              </ButtonLink>
            </div>
          }
        />
      </Container>
    );
  }

  return (
    <>
      <section className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="absolute inset-0 bg-grid opacity-30 [mask-image:linear-gradient(to_bottom,black,transparent_90%)]" />
        <Container className="relative pt-8 pb-4 sm:pt-10">
          <p className="text-sm text-mist">
            Organiser <span className="font-semibold text-paper">{access.displayName}</span>
            {access.isMasterAdmin ? <span className="ml-2 text-xs text-muted">(also Master Admin: platform tools are under /admin)</span> : null}
          </p>
          <OrganiserNav />
        </Container>
      </section>
      <Container className="py-10 sm:py-12">{children}</Container>
    </>
  );
}
