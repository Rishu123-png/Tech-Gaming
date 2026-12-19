/**
 * Tournament rules DRAFT structure.
 * Only business rules already agreed for the platform are stated as facts. Anything that
 * depends on organiser decisions (scoring tables, match counts, check-in windows) is marked
 * `pending: true` and shown as "To be confirmed". Replace with the official rulebook when approved.
 */

export interface RuleItem {
  text: string;
  pending?: boolean;
}

export interface RuleSection {
  id: string;
  title: string;
  intro: string;
  items: RuleItem[];
}

export const rulesDraftNotice =
  "Draft structure. Final rules are pending organiser confirmation and will be published before the first official tournament.";

export const generalRules: RuleSection = {
  id: "general",
  title: "General",
  intro: "Applies to every TECH GAMER tournament, Solo or Squad.",
  items: [
    { text: "Tournament entry is free at launch. No payment or premium membership is required." },
    { text: "Each player uses one reusable TECH GAMER account across all tournaments." },
    { text: "Players must complete their player profile before they can be registered for a tournament." },
    { text: "Every player must play under their own verified in-game name." },
    { text: "Organisers may disqualify players for cheating, hacking, or abusive conduct.", pending: true },
  ],
};

export const soloRules: RuleSection = {
  id: "solo",
  title: "Solo tournaments",
  intro: "For individual players competing for their own points.",
  items: [
    { text: "Each registration is for one player." },
    { text: "Players compete individually and earn points for their own placements and finishes." },
    { text: "Scoring tables and tiebreakers will be published with each tournament.", pending: true },
    { text: "Check-in windows and match schedules will be announced per tournament.", pending: true },
  ],
};

export const squadRules: RuleSection = {
  id: "squad",
  title: "Squad tournaments",
  intro: "For teams of four players, registered together.",
  items: [
    { text: "A squad consists of four players." },
    { text: "The squad leader submits the registration on behalf of all four players." },
    { text: "All four players must have completed their profiles before registration is accepted." },
    { text: "Squad points are earned by the squad and shown on the squad leaderboard.", pending: true },
    { text: "Substitution rules and roster changes will be published with each tournament.", pending: true },
  ],
};

export const rulesSections: RuleSection[] = [generalRules, soloRules, squadRules];
