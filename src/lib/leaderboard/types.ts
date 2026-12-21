/** Standings shapes. Every entry comes from get_public_standings (see docs/LEADERBOARD.md). */
export type LeaderboardMode = "solo" | "squad";

export interface LeaderboardEntry {
  rank: number;
  /** Public name: the player's IGN snapshot (solo) or the squad name snapshot (squad). */
  name: string;
  matches: number;
  wins: number;
  kills: number;
  points: number;
}

/** Runtime check for the RPC payload. Malformed rows fail the whole load rather than render partially. */
export function parseStandings(value: unknown): LeaderboardEntry[] | null {
  if (!Array.isArray(value)) return null;
  const out: LeaderboardEntry[] = [];
  for (const row of value) {
    if (!row || typeof row !== "object") return null;
    const r = row as Record<string, unknown>;
    const nums = ["rank", "matches", "wins", "kills", "points"] as const;
    if (typeof r.name !== "string") return null;
    for (const k of nums) if (typeof r[k] !== "number" || !Number.isFinite(r[k] as number)) return null;
    out.push({
      rank: r.rank as number,
      name: r.name,
      matches: r.matches as number,
      wins: r.wins as number,
      kills: r.kills as number,
      points: r.points as number,
    });
  }
  return out;
}
