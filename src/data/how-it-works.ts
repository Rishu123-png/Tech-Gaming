/** Static product copy for the homepage "How it works" section. Not player, tournament or result data. */

export interface ProcessStep {
  title: string;
  description: string;
}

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
