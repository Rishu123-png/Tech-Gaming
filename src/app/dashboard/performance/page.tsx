import type { Metadata } from "next";
import { BarChart3 } from "lucide-react";
import { getPlayerState } from "@/lib/auth/state";
import { Panel } from "@/components/dashboard/Panel";

export const metadata: Metadata = { title: "Performance" };

const metrics = ["Matches played", "Total points", "Kills", "Average placement"];

export default async function PerformancePage() {
  const state = await getPlayerState();
  if (state.status !== "ready") return null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-4xl font-extrabold uppercase sm:text-5xl">Performance</h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-mist">Your match statistics will appear here after your first recorded match.</p>
      </div>

      <Panel>
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
          <BarChart3 aria-hidden className="size-8 shrink-0 text-blue" />
          <div>
            <p className="font-display text-2xl font-bold uppercase">Not available yet</p>
            <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-mist">
              No match data has been recorded for your account, so no statistics are shown. Figures appear here only from real, verified results.
            </p>
          </div>
        </div>
      </Panel>

      <ul className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {metrics.map((m) => (
          <li key={m} className="rounded-lg border border-dashed border-line-strong bg-panel/60 p-5">
            <p className="text-sm text-muted">{m}</p>
            <p className="mt-3 font-display text-3xl font-extrabold text-muted" aria-label={`${m}: not yet recorded`}>
              —
            </p>
            <p className="mt-1 text-xs uppercase tracking-wider text-muted">Awaiting data</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
