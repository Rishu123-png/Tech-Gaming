/**
 * DEMONSTRATION DATA ONLY.
 * Nothing in this file is a real event, prize, date or player. It exists so the
 * interface can be designed and reviewed before the Supabase-backed modules land.
 * Future milestones will replace these imports with data from the database.
 */

export type TournamentStatus = "upcoming" | "live" | "completed";
export type TournamentFormat = "Solo" | "Squad";

export interface Tournament {
  id: string;
  title: string;
  format: TournamentFormat;
  status: TournamentStatus;
  entry: string;
  prize: string;
  schedule: string;
  slots?: { filled: number; total: number };
}

export interface LeaderboardEntry {
  rank: number;
  ign: string;
  matches: number;
  points: number;
  /** Positive = moved up since last update, negative = moved down, 0 = unchanged. */
  movement: number;
}

export interface ProcessStep {
  title: string;
  description: string;
}

export const featuredTournament: Tournament = {
  id: "demo-squad-showdown",
  title: "Demo Squad Showdown",
  format: "Squad",
  status: "upcoming",
  entry: "Free",
  prize: "Demo prize pool: ₹5,000",
  schedule: "Date to be announced",
  slots: { filled: 18, total: 25 },
};

export const demoTournaments: Tournament[] = [
  {
    id: "demo-solo-sprint",
    title: "Demo Solo Sprint #1",
    format: "Solo",
    status: "upcoming",
    entry: "Free",
    prize: "Demo prize: ₹2,000",
    schedule: "Date to be announced",
  },
  {
    id: "demo-squad-showdown",
    title: "Demo Squad Showdown",
    format: "Squad",
    status: "upcoming",
    entry: "Free",
    prize: "Demo prize: ₹5,000",
    schedule: "Date to be announced",
  },
  {
    id: "demo-solo-qualifier",
    title: "Demo Solo Live Qualifier",
    format: "Solo",
    status: "live",
    entry: "Free",
    prize: "Demo prize: ₹1,000",
    schedule: "Sample live event",
  },
  {
    id: "demo-squad-cup",
    title: "Demo Squad Cup — Opener",
    format: "Squad",
    status: "completed",
    entry: "Free",
    prize: "Demo prize: ₹3,000",
    schedule: "Sample completed event",
  },
  {
    id: "demo-weekend-series",
    title: "Demo Weekend Series",
    format: "Solo",
    status: "completed",
    entry: "Free",
    prize: "Demo prize: ₹1,500",
    schedule: "Sample completed event",
  },
];

export const demoLeaderboard: LeaderboardEntry[] = [
  { rank: 1, ign: "NOVA_SHADE", matches: 24, points: 412, movement: 0 },
  { rank: 2, ign: "KRYPT0N", matches: 24, points: 387, movement: 2 },
  { rank: 3, ign: "AXIOM.FF", matches: 22, points: 351, movement: -1 },
  { rank: 4, ign: "VOLT_RAZE", matches: 21, points: 329, movement: 1 },
  { rank: 5, ign: "GHOSTLINE", matches: 20, points: 304, movement: -2 },
  { rank: 6, ign: "ECLIPSE_X", matches: 19, points: 288, movement: 0 },
];

export const howItWorksSteps: ProcessStep[] = [
  {
    title: "Create your account",
    description: "Sign up for a TECH GAMER account. One reusable login for every tournament.",
  },
  {
    title: "Complete your profile",
    description: "Add your in-game name and details so organisers can verify every player.",
  },
  {
    title: "Register",
    description: "Join a Solo tournament, or let your squad leader register a team of four.",
  },
  {
    title: "Play & earn points",
    description: "Compete in scheduled matches. Every finish adds to your points tally.",
  },
  {
    title: "Track your rank",
    description: "Follow your performance and position on the live leaderboard.",
  },
];
