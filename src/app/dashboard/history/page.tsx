import type { Metadata } from "next";
import { getPlayerState } from "@/lib/auth/state";
import { fetchAcceptances, fetchUidRequests } from "@/lib/account/queries";
import { DOCUMENT_LABELS, formatDate, UID_STATUS_LABELS } from "@/lib/account/format";
import { EmptyState } from "@/components/ui/EmptyState";
import { Panel } from "@/components/dashboard/Panel";

export const metadata: Metadata = { title: "History" };

export default async function HistoryPage() {
  const state = await getPlayerState();
  if (state.status !== "ready") return null;
  const { profile } = state;
  const [acceptances, requests] = await Promise.all([fetchAcceptances(profile.id), fetchUidRequests(profile.id)]);

  type Event = { at: string; label: string; detail?: string };
  const events: Event[] = [
    { at: profile.created_at, label: "Account created" },
    ...(profile.onboarding_completed_at ? [{ at: profile.onboarding_completed_at, label: "Profile setup completed" }] : []),
    ...acceptances.map((a) => ({
      at: a.accepted_at,
      label: `Accepted ${DOCUMENT_LABELS[a.document_type]}`,
      detail: `Version ${a.document_version}`,
    })),
    ...requests.map((r) => ({
      at: r.created_at,
      label: `UID change requested`,
      detail: `${r.requested_uid} · ${UID_STATUS_LABELS[r.status]}`,
    })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-4xl font-extrabold uppercase sm:text-5xl">History</h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-mist">A record of your account activity and the agreements you have accepted.</p>
      </div>

      <Panel title="Account activity" eyebrow="Timeline">
        <ol className="flex flex-col">
          {events.map((e, i) => (
            <li key={`${e.at}-${i}`} className="relative flex gap-4 pb-6 pl-6 last:pb-0 before:absolute before:top-2 before:bottom-0 before:left-[5px] before:w-px before:bg-line-strong last:before:hidden">
              <span aria-hidden className="absolute top-1.5 left-0 size-2.5 rounded-full bg-purple" />
              <div className="min-w-0">
                <p className="font-semibold text-paper">{e.label}</p>
                {e.detail ? <p className="text-[15px] text-mist">{e.detail}</p> : null}
                <p className="mt-1 text-sm text-muted">{formatDate(e.at)}</p>
              </div>
            </li>
          ))}
        </ol>
      </Panel>

      <EmptyState
        title="No tournament history yet"
        description="Completed tournaments and your results will be listed here once you have taken part in one."
      />
    </div>
  );
}
