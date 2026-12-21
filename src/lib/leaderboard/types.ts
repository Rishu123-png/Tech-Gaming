/** Shapes for standings. No placeholder rows live in the codebase; entries come only from the database. */
export type LeaderboardMode = "solo" | "squad";

export interface LeaderboardEntry {
  rank: number;
  /** Player IGN (solo) or squad name (squad). */
  name: string;
  matches: number;
  points: number;
  /** Positive = moved up since last update, negative = moved down, 0 = unchanged. */
  movement: number;
}
