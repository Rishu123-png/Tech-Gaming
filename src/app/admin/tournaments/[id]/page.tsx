import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/Button";
import { formatIst } from "@/components/registration/display";
import { TournamentForm } from "@/components/admin/TournamentForm";
import { DataRow, Panel } from "@/components/dashboard/Panel";
import { FormatTag, LoadError, PageHeader, TournamentStatusChip } from "@/components/admin/AdminUi";
import { getAdminTournament, tournamentHasRegistrations } from "@/lib/admin/queries";
import { isoToIstLocal } from "@/lib/admin/tournament-schema";
import { entryFeeLabel, gameLabel } from "@/lib/admin/constants";

export const metadata: Metadata = { title: "Tournament" };

export default async function AdminTournamentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const tournament = await getAdminTournament(id);
  if (!tournament.ok) {
    return <LoadError message="This tournament could not be loaded right now. Refresh the page in a moment." />;
  }
  if (!tournament.data) notFound();
  const t = tournament.data;

  const entries = await tournamentHasRegistrations(t.id);
  const formatLocked = entries.ok && entries.data;
  const created = sp.created === "1";

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Tournament"
        title={t.title}
        description={`Slug: ${t.slug}`}
        actions={
          <ButtonLink href={`/admin/registrations?tournament=${t.id}`} variant="secondary">
            View registrations
          </ButtonLink>
        }
      />

      {created ? (
        <div role="status" className="rounded-lg border border-blue/40 bg-blue/10 p-4 text-base text-paper">
          Tournament created. It is saved as {t.status === "draft" ? "a draft, hidden from players" : `${t.status}`}.
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <TournamentStatusChip status={t.status} />
        <FormatTag format={t.format} />
        {t.is_demo ? <span className="rounded-sm border border-line-strong px-2 py-0.5 font-display text-xs font-bold uppercase text-muted">Demo</span> : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
        <Panel id="tournament-facts" title="Details" eyebrow="Read only">
          <dl>
            <DataRow label="Game" value={gameLabel(t.game)} />
            <DataRow label="Entry fee" value={entryFeeLabel(t.entry_fee_type)} />
            <DataRow label="Format" value={t.format === "squad" ? "Squad" : "Solo"} />
            <DataRow label="Starts" value={formatIst(t.starts_at) ?? "Not set"} />
            <DataRow label="Ends" value={formatIst(t.ends_at) ?? "Not set"} />
            <DataRow label="Registration closes" value={formatIst(t.registration_deadline) ?? "Not set"} />
            <DataRow label="Created" value={formatIst(t.created_at) ?? ""} />
            <DataRow label="Last updated" value={formatIst(t.updated_at) ?? ""} />
          </dl>
          <p className="mt-4 text-sm text-muted">
            Tournament changes are recorded in the <Link href="/admin/audit" className="font-semibold text-blue underline-offset-4 hover:underline">audit log</Link>.
          </p>
        </Panel>

        <Panel id="edit-tournament" title="Edit tournament" eyebrow="Update">
          {formatLocked ? (
            <p role="note" className="mb-5 rounded-md border border-line-strong bg-panel-raised p-3 text-sm text-mist">
              This tournament already has entries, so its format cannot be changed.
            </p>
          ) : null}
          <TournamentForm
            mode="edit"
            tournamentId={t.id}
            formatLocked={formatLocked}
            defaults={{
              title: t.title,
              slug: t.slug,
              format: t.format,
              entry_fee_type: t.entry_fee_type,
              status: t.status,
              starts_at: isoToIstLocal(t.starts_at),
              ends_at: isoToIstLocal(t.ends_at),
              registration_deadline: isoToIstLocal(t.registration_deadline),
            }}
          />
        </Panel>
      </div>
    </div>
  );
}
