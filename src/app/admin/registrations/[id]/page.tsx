import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DataRow, Panel } from "@/components/dashboard/Panel";
import { formatIst } from "@/components/registration/display";
import { FormatTag, LoadError, PageHeader, RegistrationStatusChip, TournamentStatusChip } from "@/components/admin/AdminUi";
import { getAdminRegistration } from "@/lib/admin/queries";

export const metadata: Metadata = { title: "Registration" };

export default async function AdminRegistrationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const result = await getAdminRegistration(id);
  if (!result.ok) {
    return <LoadError message="This registration could not be loaded right now. Refresh the page in a moment." />;
  }
  if (!result.data) notFound();
  const r = result.data;
  const isSquad = r.format === "squad";
  const displayName = isSquad ? (r.team?.name ?? r.team_name_snapshot ?? "Unnamed squad") : (r.player?.player_name ?? "Unnamed player");

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <Link href="/admin/registrations" className="w-fit py-2 text-sm font-semibold text-blue underline-offset-4 hover:underline">
          ← Back to registrations
        </Link>
        <PageHeader eyebrow="Registration" title={displayName} description={`Registration ID ${r.id}`} />
        <div className="flex flex-wrap items-center gap-3">
          <RegistrationStatusChip status={r.status} />
          <FormatTag format={r.format} />
          {r.tournament ? <TournamentStatusChip status={r.tournament.status} /> : null}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel id="registration-facts" title="Registration" eyebrow="Entry">
          <dl>
            <DataRow label="Tournament" value={r.tournament ? <Link href={`/admin/tournaments/${r.tournament_id}`} className="text-blue underline-offset-4 hover:underline">{r.tournament.title}</Link> : "Unavailable"} />
            <DataRow label="Format" value={isSquad ? "Squad" : "Solo"} />
            <DataRow label="Status" value={r.status.charAt(0).toUpperCase() + r.status.slice(1)} />
            <DataRow label="Registered" value={formatIst(r.created_at) ?? ""} />
            <DataRow label="Last updated" value={formatIst(r.updated_at) ?? ""} />
          </dl>
        </Panel>

        <Panel id="player-facts" title={isSquad ? "Squad" : "Player"} eyebrow="Details">
          <dl>
            {isSquad ? (
              <DataRow label="Squad name" value={r.team?.name ?? r.team_name_snapshot ?? "Not recorded"} />
            ) : (
              <>
                <DataRow label="Player name" value={r.player?.player_name ?? "Not recorded"} />
                <DataRow label="Public player ID" value={r.player?.public_id ?? r.public_player_id_snapshot ?? "Not recorded"} />
                <DataRow label="Free Fire IGN" value={r.player?.free_fire_ign ?? r.ign_snapshot ?? "Not recorded"} />
                <DataRow label="Free Fire UID" value={<span className="font-mono">{r.player?.free_fire_uid ?? r.uid_snapshot ?? "Not recorded"}</span>} />
                <DataRow label="Instagram" value={r.player?.instagram_username ? `@${r.player.instagram_username}` : "Not provided"} />
                <DataRow label="Kick" value={r.player?.kick_username ?? "Not provided"} />
              </>
            )}
          </dl>
        </Panel>
      </div>

      <p className="text-sm text-muted">
        Registration snapshots (IGN, UID, squad name) are kept as they were entered. This view is read only. The database does not provide administrator
        status changes for registrations yet, so none are offered here.
      </p>
    </div>
  );
}
