import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TournamentForm } from "@/components/admin/TournamentForm";
import { DataRow, Panel } from "@/components/dashboard/Panel";
import { formatIst } from "@/components/registration/display";
import { FormatTag, LoadError, PageHeader, TournamentStatusChip } from "@/components/admin/AdminUi";
import { getOrganiserAccess } from "@/lib/organiser/access";
import { isoToIstLocal } from "@/lib/admin/tournament-schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Tournament" };

interface OrganiserRegistration {
  registration_id: string;
  registration_format: string;
  registration_status: string;
  registered_at: string;
  public_player_id: string | null;
  player_name: string | null;
  free_fire_ign: string | null;
  free_fire_uid: string | null;
  team_name: string | null;
}

export default async function OrganiserTournamentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const access = await getOrganiserAccess();
  if (access.status !== "organiser") return <LoadError message="Your organiser access could not be confirmed. Refresh the page." />;

  const supabase = await createSupabaseServerClient();
  // A tournament owned by another organiser is "not found" here, not "forbidden", so its existence is not revealed.
  const { data: t, error } = await supabase
    .from("tournaments")
    .select("id, title, slug, format, status, starts_at, ends_at, registration_deadline, created_at, updated_at")
    .eq("id", id)
    .eq("organiser_id", access.organiserId)
    .maybeSingle();
  if (error) return <LoadError message="This tournament could not be loaded right now. Refresh the page in a moment." />;
  if (!t) notFound();

  const { data: regData, error: regError } = await supabase.rpc("list_organiser_registrations", {
    p_tournament_id: t.id,
    p_limit: 50,
    p_offset: 0,
  });
  if (regError) return <LoadError message="Registrations could not be loaded right now. Refresh the page in a moment." />;
  const registrations = (regData ?? []) as OrganiserRegistration[];
  const formatLocked = registrations.length > 0;
  const created = sp.created === "1";

  return (
    <div className="flex flex-col gap-8">
      <PageHeader eyebrow="Organiser" title={t.title} description={`Slug: ${t.slug}`} />

      {created ? (
        <div role="status" className="rounded-lg border border-blue/40 bg-blue/10 p-4 text-base text-paper">
          Tournament created. It is saved as {t.status === "draft" ? "a draft, hidden from players" : `${t.status}`}.
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <TournamentStatusChip status={t.status} />
        <FormatTag format={t.format} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
        <Panel id="tournament-facts" title="Details" eyebrow="Read only">
          <dl>
            <DataRow label="Format" value={t.format === "squad" ? "Squad" : "Solo"} />
            <DataRow label="Starts" value={formatIst(t.starts_at) ?? "Not set"} />
            <DataRow label="Ends" value={formatIst(t.ends_at) ?? "Not set"} />
            <DataRow label="Registration closes" value={formatIst(t.registration_deadline) ?? "Not set"} />
            <DataRow label="Last updated" value={formatIst(t.updated_at) ?? ""} />
          </dl>
          <p className="mt-4 text-sm text-muted">
            Your changes are recorded in the platform audit log. Only the Master Admin can change a tournament&apos;s organiser.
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
            scope="organiser"
            tournamentId={t.id}
            formatLocked={formatLocked}
            defaults={{
              title: t.title,
              slug: t.slug,
              format: t.format,
              status: t.status,
              starts_at: isoToIstLocal(t.starts_at),
              ends_at: isoToIstLocal(t.ends_at),
              registration_deadline: isoToIstLocal(t.registration_deadline),
            }}
          />
        </Panel>
      </div>

      <Panel id="registrations" title="Registrations" eyebrow={`${registrations.length} shown (up to 50)`}>
        {registrations.length === 0 ? (
          <p className="text-mist">No players have registered yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-line font-display text-xs font-bold uppercase tracking-[0.14em] text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2">Player</th>
                  <th scope="col" className="px-3 py-2">Free Fire IGN</th>
                  <th scope="col" className="px-3 py-2">UID</th>
                  <th scope="col" className="px-3 py-2">Squad</th>
                  <th scope="col" className="px-3 py-2">Status</th>
                  <th scope="col" className="px-3 py-2">Registered</th>
                </tr>
              </thead>
              <tbody>
                {registrations.map((r) => (
                  <tr key={r.registration_id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-paper">
                      {r.player_name ?? "Player"} <span className="text-xs text-muted">{r.public_player_id}</span>
                    </td>
                    <td className="px-3 py-2 text-mist">{r.free_fire_ign ?? "-"}</td>
                    <td className="px-3 py-2 font-mono text-mist">{r.free_fire_uid ?? "-"}</td>
                    <td className="px-3 py-2 text-mist">{r.team_name ?? "-"}</td>
                    <td className="px-3 py-2 text-mist">{r.registration_status}</td>
                    <td className="px-3 py-2 text-mist">{formatIst(r.registered_at) ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <p className="text-sm text-muted">
        Back to <Link href="/organiser" className="font-semibold text-blue underline-offset-4 hover:underline">my tournaments</Link>.
      </p>
    </div>
  );
}
