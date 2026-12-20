/**
 * Shapes returned by the Milestone 4 database functions (see supabase/migrations/20261218101000,
 * 20261218101200 and 20261218101300). Keep these in step with the SQL. No UIDs or account ids appear here.
 */

export type TournamentFormat = "solo" | "squad";
export type TournamentStatus = "upcoming" | "live" | "completed" | "cancelled";

/** A tournament row as a player may read it (non-draft, not demo). Slots are not stored, so none are shown. */
export interface PublicTournament {
  id: string;
  slug: string;
  title: string;
  format: TournamentFormat;
  status: TournamentStatus;
  starts_at: string | null;
  ends_at: string | null;
  registration_deadline: string | null;
}

export interface RosterMember {
  public_id: string;
  free_fire_ign: string;
  role: "solo" | "leader" | "member";
}

/** One entry from get_my_registrations(). */
export interface MyRegistration {
  id: string;
  tournament_id: string;
  format: TournamentFormat;
  status: string;
  created_at: string;
  tournament_title: string;
  registration_deadline: string | null;
  team_id: string | null;
  team_name: string | null;
  /** Authoritative: the database checks status, window, and whether the caller is the solo player or squad leader. */
  can_withdraw: boolean;
  roster: RosterMember[];
}

export interface SquadInvitationRef {
  invitation_id: string;
  public_id: string;
}

/** One entry from get_my_squads(). `invitations` is only populated for the leader. */
export interface MySquad {
  team_id: string;
  name: string;
  role: "leader" | "member";
  members: RosterMember[];
  invitations: SquadInvitationRef[];
}

/** One entry from list_my_squad_invitations(). */
export interface MySquadInvitation {
  invitation_id: string;
  team_name: string;
  leader_public_id: string;
  created_at: string;
}

export interface ConsentMember {
  public_id: string;
  free_fire_ign: string;
  role: "leader" | "member";
  consented: boolean;
}

/** One result from get_squad_consent_status(tournament, team). Null for non-members. */
export interface SquadConsentStatus {
  tournament_id: string;
  team_id: string;
  team_name: string;
  is_leader: boolean;
  window_open: boolean;
  registered: boolean;
  members: ConsentMember[];
}
