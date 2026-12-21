import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAdminAccess } from "@/lib/admin/access";
import { Container } from "@/components/ui/Container";
import { ButtonLink } from "@/components/ui/Button";
import { AdminNav, Notice } from "@/components/admin/AdminUi";

export const metadata: Metadata = {
  title: { default: "Admin", template: "%s | Admin | TECH GAMER" },
  robots: { index: false, follow: false },
};

/**
 * Authoritative access control for every /admin route. The proxy is a fast gate; this layout checks the
 * signed-in profile (role and account status) before any admin page renders. Every RPC, RLS policy and
 * server action checks is_admin() again in the database or on the server.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const access = await getAdminAccess();

  if (access.status === "signed-out") redirect("/login?next=/admin");
  if (access.status === "unverified") redirect("/verify-email");
  if (access.status === "onboarding") redirect("/onboarding");

  if (access.status === "not-configured") {
    return (
      <Container className="py-16">
        <Notice title="Admin is not connected yet" body="The admin dashboard needs the Supabase project to be configured. The site owner needs to add the environment variables described in the setup guide." />
      </Container>
    );
  }
  if (access.status === "unavailable") {
    return (
      <Container className="py-16">
        <Notice title="We could not check your access" body="Something went wrong while checking administrator access. Refresh the page in a moment." />
      </Container>
    );
  }
  if (access.status !== "admin") {
    return (
      <Container className="py-16">
        <Notice
          title="Access denied"
          body="This area is for TECH GAMER administrators. If you think you should have access, contact the site owner."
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
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-mist">
              Signed in as <span className="font-semibold text-paper">{access.displayName}</span>{" "}
              <span className="font-display text-xs font-bold uppercase tracking-[0.16em] text-purple-soft">Administrator</span>
            </p>
            <p className="font-display text-xs font-bold uppercase tracking-[0.16em] text-muted">Admin ID {access.publicId}</p>
          </div>
          <AdminNav />
        </Container>
      </section>
      <Container className="py-10 sm:py-12">{children}</Container>
    </>
  );
}
