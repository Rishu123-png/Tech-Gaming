"use client";

import { useState } from "react";
import { LeaderboardTable } from "@/components/leaderboard/LeaderboardTable";
import { Tabs } from "@/components/ui/Tabs";
import type { LeaderboardEntry, LeaderboardMode } from "@/lib/leaderboard/types";

const modes: { id: LeaderboardMode; label: string }[] = [
  { id: "solo", label: "Solo" },
  { id: "squad", label: "Squad" },
];

/**
 * Solo / Squad leaderboard with accessible tabs. Each switch remounts the panel so the
 * points count up again, which makes the change legible without any extra chrome.
 */
export function LeaderboardBoard({
  initialMode,
  solo,
  squad,
  error = false,
}: {
  initialMode: LeaderboardMode;
  solo: LeaderboardEntry[];
  squad: LeaderboardEntry[];
  /** True when the standings could not be loaded. Shows an explicit alert, never placeholder data. */
  error?: boolean;
}) {
  const [mode, setMode] = useState<LeaderboardMode>(initialMode);
  const isSquad = mode === "squad";

  return (
    <div className="flex flex-col gap-6">
      <Tabs
        label="Leaderboard mode"
        items={modes}
        value={mode}
        onChange={setMode}
        panelId="leaderboard-panel"
        className="w-full sm:w-auto"
      />

      <div id="leaderboard-panel" role="tabpanel" key={mode} className="animate-fade-up">
        {error ? (
          <div role="alert" className="rounded-lg border border-line bg-panel p-6">
            <p className="font-display text-lg font-bold uppercase tracking-wide">Standings could not be loaded</p>
            <p className="mt-2 text-sm leading-relaxed text-mist">Something went wrong while loading the standings. Refresh the page to try again.</p>
          </div>
        ) : (
          <LeaderboardTable
            animate
            entries={isSquad ? squad : solo}
            nameLabel={isSquad ? "Squad name" : "Player IGN"}
            caption={isSquad ? "Squad standings" : "Solo standings"}
          />
        )}
      </div>
    </div>
  );
}
