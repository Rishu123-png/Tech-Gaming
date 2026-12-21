import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/Button";
import { formatIst } from "@/components/registration/display";
import { FormatTag, LoadError, PageHeader, TournamentStatusChip } from "@/components/admin/AdminUi";
import { getOrganiserAccess } from "@/lib/organiser/access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My tournaments" };

interface OwnTournament {
  id: string;
  title: string;
  slug: string;
  format: "solo" | "squad";
  status: "draft" | "upcoming" | "live" | "completed" | "cancelled";
  starts_at: string | null;
  registration_deadline: string | null;
}

export default async function OrganiserHomePage() {
  const access = await getOrganiserAccess();
  if (access.status !== "organiser") return <LoadError message="Your organiser access could not be confirmed. Refresh the page." />;

  const supabase = await createSupabaseServerClient();
  // Explicit owner filter, on top of RLS: this page lists only the organiser's own tournaments.
  const { data, error } = await supabase
    .from("tournaments")
    .select("id, title, slug, format, status, starts_at, registration_deadline")
    .eq("organiser_id", access.organiserId)
    .order("starts_at", { ascending: true, nullsFirst: false })
    .limit(100);

  if (error) return <LoadError message="Your tournaments could not be loaded right now. Refresh the page in a moment." />;
  const rows = (data ?? []) as OwnTournament[];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Organiser"
        title="My tournaments"
        description="Only the tournaments you organise are listed here. Drafts are hidden from players. Dates are in IST."
        actions={
          <ButtonLink href="/organiser/tournaments/new" variant="primary">
            New tournament
          </ButtonLink>
        }
      />

      {rows.length === 0 ? (
        <section className="rounded-lg border border-line bg-panel p-8 text-center text-mist">
          <p>You have not created a tournament yet.</p>
        </section>
      ) : (
        <section aria-label="Your tournaments" className="overflow-x-auto rounded-lg border border-line bg-panel">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-line font-display text-xs font-bold uppercase tracking-[0.14em] text-muted">
              <tr>
                <th scope="col" className="px-4 py-3">Title</th>
                <th scope="col" className="px-4 py-3">Format</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Starts</th>
                <th scope="col" className="px-4 py-3">Registration closes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3">
                    <Link href={`/organiser/tournaments/${t.id}`} className="font-semibold text-paper underline-offset-4 hover:underline">
                      {t.title}
                    </Link>
                    <div className="text-xs text-muted">{t.slug}</div>
                  </td>
                  <td className="px-4 py-3">
                    <FormatTag format={t.format} />
                  </td>
                  <td className="px-4 py-3">
                    <TournamentStatusChip status={t.status} />
                  </td>
                  <td className="px-4 py-3 text-mist">{formatIst(t.starts_at) ?? "Not set"}</td>
                  <td className="px-4 py-3 text-mist">{formatIst(t.registration_deadline) ?? "Not set"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
