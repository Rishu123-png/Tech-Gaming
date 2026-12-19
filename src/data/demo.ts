/**
 * DEMONSTRATION DATA ONLY.
 * Nothing in this file is a real event, prize, date, team or player. It exists so the
 * interface can be designed and reviewed before the Supabase-backed modules land.
 * Later milestones replace these imports with database queries; keep the shapes in sync.
 */

export type TournamentStatus = "upcoming" | "live" | "completed";
export type TournamentFormat = "Solo" | "Squad";
export type LeaderboardMode = "solo" | "squad";

export interface TournamentSlots {
  filled: number;
  total: number;
}

export interface Tournament {
  /** Also used as the public URL slug: /tournaments/[id]. */
  id: string;
  title: string;
  format: TournamentFormat;
  status: TournamentStatus;
  entry: string;
  prize: string;
  schedule: string;
  slots?: TournamentSlots;
  summary: string;
}

export interface LeaderboardEntry {
  rank: number;
  /** Player IGN (solo) or squad name (squad). */
  name: string;
  matches: number;
  points: number;
  /** Positive = moved up since last update, negative = moved down, 0 = unchanged. */
  movement: number;
}

export interface ProcessStep {
  title: string;
  description: string;
}

export const demoTournaments: Tournament[] = [
  {
    id: "demo-solo-sprint",
    title: "Demo Solo Sprint #1",
    format: "Solo",
    status: "upcoming",
    entry: "Free",
    prize: "Demo prize: ₹2,000",
    schedule: "Date to be announced",
    summary:
      "A short solo format used to preview registration, check-in and scoring pages. Demonstration listing only.",
  },
  {
    id: "demo-squad-showdown",
    title: "Demo Squad Showdown",
    format: "Squad",
    status: "upcoming",
    entry: "Free",
    prize: "Demo prize pool: ₹5,000",
    schedule: "Date to be announced",
    slots: { filled: 18, total: 25 },
    summary:
      "A squad-of-four format sample. In the live product, the squad leader registers all four players in one submission.",
  },
  {
    id: "demo-solo-weekend-cup",
    title: "Demo Solo Weekend Cup",
    format: "Solo",
    status: "upcoming",
    entry: "Free",
    prize: "Demo prize: ₹3,000",
    schedule: "Weekend (exact date TBA)",
    slots: { filled: 9, total: 40 },
    summary: "A weekend solo bracket sample showing how open slots and schedules will be displayed.",
  },
  {
    id: "demo-solo-qualifier",
    title: "Demo Solo Live Qualifier",
    format: "Solo",
    status: "live",
    entry: "Free",
    prize: "Demo prize: ₹1,000",
    schedule: "Sample live event",
    summary: "A sample live solo qualifier showing the live status treatment. No real match is running.",
  },
  {
    id: "demo-squad-live-series",
    title: "Demo Squad Live Series",
    format: "Squad",
    status: "live",
    entry: "Free",
    prize: "Demo prize: ₹4,000",
    schedule: "Sample live event",
    summary: "A sample live squad series. Used to preview match-in-progress presentation for teams.",
  },
  {
    id: "demo-squad-cup",
    title: "Demo Squad Cup — Opener",
    format: "Squad",
    status: "completed",
    entry: "Free",
    prize: "Demo prize: ₹3,000",
    schedule: "Sample completed event",
    summary: "A sample completed squad event. Results pages will link here once the results module exists.",
  },
  {
    id: "demo-weekend-series",
    title: "Demo Weekend Series",
    format: "Solo",
    status: "completed",
    entry: "Free",
    prize: "Demo prize: ₹1,500",
    schedule: "Sample completed event",
    summary: "A sample completed solo series used to preview the completed-event state.",
  },
];

export function getTournamentById(id: string): Tournament | undefined {
  return demoTournaments.find((t) => t.id === id);
}

export const featuredTournament: Tournament =
  getTournamentById("demo-squad-showdown") ?? demoTournaments[0];

export const demoSoloLeaderboard: LeaderboardEntry[] = [
  { rank: 1, name: "NOVA_SHADE", matches: 24, points: 412, movement: 0 },
  { rank: 2, name: "KRYPT0N", matches: 24, points: 387, movement: 2 },
  { rank: 3, name: "AXIOM.FF", matches: 22, points: 351, movement: -1 },
  { rank: 4, name: "VOLT_RAZE", matches: 21, points: 329, movement: 1 },
  { rank: 5, name: "GHOSTLINE", matches: 20, points: 304, movement: -2 },
  { rank: 6, name: "ECLIPSE_X", matches: 19, points: 288, movement: 0 },
];

export const demoSquadLeaderboard: LeaderboardEntry[] = [
  { rank: 1, name: "SQUAD NOVA", matches: 18, points: 466, movement: 1 },
  { rank: 2, name: "IRON TEMPEST", matches: 18, points: 431, movement: 0 },
  { rank: 3, name: "BLUE HAVOC", matches: 17, points: 398, movement: -1 },
  { rank: 4, name: "NEON WOLVES", matches: 16, points: 362, movement: 3 },
  { rank: 5, name: "RAZOR UNIT", matches: 15, points: 333, movement: -2 },
  { rank: 6, name: "PULSE CREW", matches: 14, points: 301, movement: 0 },
];

/** Kept for the homepage preview: the top solo standings. */
export const demoLeaderboard = demoSoloLeaderboard;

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
