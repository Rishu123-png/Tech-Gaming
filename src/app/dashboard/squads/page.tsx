import type { Metadata } from "next";
import { getPlayerState } from "@/lib/auth/state";
import { fetchSquadMemberships } from "@/lib/account/queries";
import { formatDate } from "@/lib/account/format";
import { EmptyState } from "@/components/ui/EmptyState";
import { Panel, StatusPill } from "@/components/dashboard/Panel";

export const metadata: Metadata = { title: "My Squads" };

export default async function SquadsPage() {
  const state = await getPlayerState();
  if (state.status !== "ready") return null;
  const memberships = await fetchSquadMemberships(state.profile.id);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-4xl font-extrabold uppercase sm:text-5xl">My squads</h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-mist">Squads are teams of four players. Your squad leader submits the registration for the whole team.</p>
      </div>

      {memberships.length === 0 ? (
        <EmptyState
          title="You are not in a squad yet"
          description="Squad creation and invitations arrive with tournament registration in a later release. Once you join a squad, it will appear here."
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {memberships.map((m) => (
            <li key={m.team_id}>
              <Panel>
                <div className="flex items-center justify-between gap-3">
                  <p className="font-display text-2xl font-bold uppercase break-words [overflow-wrap:anywhere]">{m.team_name ?? "Squad"}</p>
                  <StatusPill tone={m.role === "leader" ? "purple" : "muted"}>{m.role === "leader" ? "Leader" : "Member"}</StatusPill>
                </div>
                <p className="mt-2 text-sm text-muted">Joined {formatDate(m.joined_at)}</p>
              </Panel>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
