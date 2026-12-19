export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export const faqItems: FaqItem[] = [
  {
    id: "entry-fee",
    question: "Is it free to join a tournament?",
    answer:
      "Yes. Tournament entry is free at launch. TECH GAMER has no payment gateway and no premium membership in its initial release.",
  },
  {
    id: "solo-vs-squad",
    question: "What is the difference between Solo and Squad?",
    answer:
      "Solo tournaments are for individual players who compete for their own points. Squad tournaments are for teams of four, registered together and scored as a squad.",
  },
  {
    id: "squad-registration",
    question: "Who registers a squad?",
    answer:
      "The squad leader submits the registration for all four players. Each player must have a completed profile before the squad can be accepted.",
  },
  {
    id: "account",
    question: "Do I need an account?",
    answer:
      "Yes, you will need a TECH GAMER account to register. Accounts are reusable across tournaments. Account creation is not yet live, so sign-up is currently a placeholder.",
  },
  {
    id: "leaderboard",
    question: "How does the leaderboard work?",
    answer:
      "Points earned across your matches build your rank. Solo and Squad have separate leaderboards. Detailed scoring tables will be published with each tournament. The standings shown on this site are demonstration data.",
  },
  {
    id: "dates",
    question: "When do tournaments start?",
    answer:
      "Each tournament publishes its own schedule. Dates shown on this site are placeholders until organisers confirm them.",
  },
  {
    id: "results",
    question: "Where can I see past results?",
    answer:
      "Completed tournaments will link to their results and history once the results module is available. Current completed events are demonstration listings.",
  },
  {
    id: "affiliation",
    question: "Is TECH GAMER affiliated with Garena or Free Fire?",
    answer:
      "No. TECH GAMER is an independent tournament platform. It is not affiliated with, endorsed by, or sponsored by Garena or Free Fire.",
  },
];
