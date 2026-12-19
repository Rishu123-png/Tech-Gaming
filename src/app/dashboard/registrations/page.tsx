import type { Metadata } from "next";
import { CalendarClock } from "lucide-react";
import { getPlayerState } from "@/lib/auth/state";
import { fetchRegistrations } from "@/lib/account/queries";
import { formatDate } from "@/lib/account/format";
import { EmptyState } from "@/components/ui/EmptyState";
import { Panel, StatusPill } from "@/components/dashboard/Panel";

export const metadata: Metadata = { title: "My Registrations" };

export default async function RegistrationsPage() {
  const state = await getPlayerState();
  if (state.status !== "ready") return null;
  const registrations = await fetchRegistrations(state.profile.id);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-4xl font-extrabold uppercase sm:text-5xl">My registrations</h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-mist">Your Solo and Squad tournament entries will be listed here.</p>
      </div>

      {registrations.length === 0 ? (
        <EmptyState
          title="No registrations yet"
          description="Tournament registration is not open yet. It arrives in a later release, and your entries will appear here once it does."
        />
      ) : (
        <ul className="grid gap-4">
          {registrations.map((r) => (
            <li key={r.id}>
              <Panel>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="font-display text-xl font-bold uppercase">{r.format === "solo" ? "Solo entry" : "Squad entry"}</p>
                  <StatusPill tone="muted">{r.status}</StatusPill>
                </div>
                <p className="mt-2 text-sm text-muted">Submitted {formatDate(r.created_at)}</p>
              </Panel>
            </li>
          ))}
        </ul>
      )}

      <Panel>
        <div className="flex gap-4">
          <CalendarClock aria-hidden className="mt-0.5 size-6 shrink-0 text-blue" />
          <p className="text-[15px] leading-relaxed text-mist">
            Entries keep the Player ID, IGN and UID you had at the time you registered, so results stay accurate even if your details change later.
          </p>
        </div>
      </Panel>
    </div>
  );
}
