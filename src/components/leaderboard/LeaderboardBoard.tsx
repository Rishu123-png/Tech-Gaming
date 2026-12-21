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
}: {
  initialMode: LeaderboardMode;
  solo: LeaderboardEntry[];
  squad: LeaderboardEntry[];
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
        <LeaderboardTable
          animate
          entries={isSquad ? squad : solo}
          nameLabel={isSquad ? "Squad name" : "Player IGN"}
          caption={isSquad ? "Squad standings" : "Solo standings"}
        />
      </div>
    </div>
  );
}
