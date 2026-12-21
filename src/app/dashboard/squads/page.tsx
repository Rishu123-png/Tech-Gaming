import type { Metadata } from "next";
import Link from "next/link";
import { getPlayerState } from "@/lib/auth/state";
import { getMySquadInvitations, getMySquads, getMyRegistrations, getSquadConsentStatus, listPublicTournaments } from "@/lib/registration/queries";
import {
  SQUAD_SIZE,
  closedMessage,
  consentProgress,
  invitationExpiry,
  registrationWindow,
} from "@/lib/registration/rules";
import type { MyRegistration, MySquad, MySquadInvitation, PublicTournament, SquadConsentStatus } from "@/lib/registration/types";
import type { LoadResult } from "@/lib/registration/queries";
import { EmptyState } from "@/components/ui/EmptyState";
import { Panel, StatusPill } from "@/components/dashboard/Panel";
import {
  ConsentForm,
  CreateSquadForm,
  InvitationDecisionForm,
  InviteForm,
  RegisterSquadForm,
} from "@/components/registration/forms";
import {
  ErrorPanel,
  FormatChip,
  InfoNote,
  RosterList,
  SectionHeading,
  TournamentStatusChip,
  formatIst,
} from "@/components/registration/display";

export const metadata: Metadata = { title: "My Squads" };

export default async function SquadsPage() {
  const state = await getPlayerState();
  if (state.status !== "ready") return null;

  const now = new Date();
  const me = state.profile.public_id;
  const [squadsResult, invitationsResult, tournamentsResult, registrationsResult] = await Promise.all([
    getMySquads(),
    getMySquadInvitations(),
    listPublicTournaments(),
    getMyRegistrations(),
  ]);

  const squadTournaments = tournamentsResult.ok ? tournamentsResult.data.filter((t) => t.format === "squad") : [];
  const registrations = registrationsResult.ok ? registrationsResult.data : [];
  const squads = squadsResult.ok ? squadsResult.data : [];

  // Consent status is only needed for squads that can still register. Each lookup is member-only.
  const pairs = squads.flatMap((s) =>
    squadTournaments
      .filter((t) => registrationWindow(t, now).kind === "open")
      .filter((t) => !registrations.some((r) => r.team_id === s.team_id && r.tournament_id === t.id && r.status !== "withdrawn"))
      .map((t) => ({ tournament: t, squad: s })),
  );
  const consentResults = await Promise.all(pairs.map((p) => getSquadConsentStatus(p.tournament.id, p.squad.team_id)));
  const consentByKey = new Map<string, LoadResult<SquadConsentStatus | null>>(
    pairs.map((p, i) => [`${p.tournament.id}:${p.squad.team_id}`, consentResults[i]]),
  );

  return (
    <div className="flex flex-col gap-10">
      <div>
        <h1 className="font-display text-4xl font-extrabold uppercase sm:text-5xl">My squads</h1>
        <p className="mt-3 max-w-3xl text-base leading-relaxed text-mist">
          A squad has exactly four players. You can be in more than one squad. Each player can enter a given tournament only once, through one squad,
          and the database enforces that. Every member must agree before the leader can register the squad.
        </p>
      </div>

      <section aria-labelledby="create-squad" className="flex flex-col gap-5">
        <SectionHeading id="create-squad" eyebrow="Start a team" title="Create a squad" />
        <Panel id="create-squad-panel" title="New squad" eyebrow="You become the leader">
          <CreateSquadForm />
        </Panel>
      </section>

      <section aria-labelledby="invitations" className="flex flex-col gap-5">
        <SectionHeading id="invitations" eyebrow="Invitations" title="Pending invitations" description="Accepting adds you to the squad. Invitations expire after seven days." />
        {!invitationsResult.ok ? (
          <ErrorPanel title="We couldn't load your invitations" body="Refresh the page in a moment. Nothing has changed." />
        ) : invitationsResult.data.length === 0 ? (
          <EmptyState title="No pending invitations" description="When a squad leader invites your Player ID, the invitation appears here." />
        ) : (
          <ul className="grid gap-5 md:grid-cols-2">
            {invitationsResult.data.map((inv) => (
              <li key={inv.invitation_id}>
                <InvitationCard invitation={inv} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="my-squads" className="flex flex-col gap-5">
        <SectionHeading id="my-squads" eyebrow="Your teams" title="My squads" />
        {!squadsResult.ok ? (
          <ErrorPanel title="We couldn't load your squads" body="Refresh the page in a moment. Nothing has changed." />
        ) : squads.length === 0 ? (
          <EmptyState title="You are not in a squad yet" description="Create a squad above, or accept an invitation from a leader." />
        ) : (
          <ul className="grid gap-6">
            {squads.map((s) => (
              <li key={s.team_id}>
                <SquadCard
                  squad={s}
                  me={me}
                  squadTournaments={squadTournaments}
                  tournamentsUnavailable={!tournamentsResult.ok}
                  registrations={registrations}
                  registrationsUnavailable={!registrationsResult.ok}
                  consentByKey={consentByKey}
                  now={now}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <InfoNote>
        Squad entries are withdrawn by the squad leader from{" "}
        <Link href="/dashboard/registrations" className="inline-flex min-h-11 items-center py-3 font-semibold text-blue underline-offset-4 hover:underline">
          My registrations
        </Link>
        , before the deadline. Withdrawal is permanent: once withdrawn, the squad cannot re-enter that tournament.
      </InfoNote>
    </div>
  );
}

function InvitationCard({ invitation }: { invitation: MySquadInvitation }) {
  const expiry = invitationExpiry(invitation.created_at);
  const expires = expiry ? formatIst(expiry.toISOString()) : null;
  return (
    <Panel id={`invitation-${invitation.invitation_id}`} title={invitation.team_name} eyebrow="Squad invitation" className="flex h-full flex-col gap-5">
      <dl className="grid gap-2 text-sm text-mist">
        <div>
          <dt className="inline text-muted">From leader: </dt>
          <dd className="inline font-display font-bold tracking-wider tabular-nums text-paper">{invitation.leader_public_id}</dd>
        </div>
        <div>
          <dt className="inline text-muted">Received: </dt>
          <dd className="inline text-paper">{formatIst(invitation.created_at) ?? "Unknown"}</dd>
        </div>
        <div>
          <dt className="inline text-muted">Expires: </dt>
          <dd className="inline text-paper">{expires ?? "Unknown"}</dd>
        </div>
      </dl>
      <div className="mt-auto">
        <InvitationDecisionForm invitationId={invitation.invitation_id} />
      </div>
    </Panel>
  );
}

function SquadCard({
  squad,
  me,
  squadTournaments,
  tournamentsUnavailable,
  registrations,
  registrationsUnavailable,
  consentByKey,
  now,
}: {
  squad: MySquad;
  me: string;
  squadTournaments: PublicTournament[];
  tournamentsUnavailable: boolean;
  registrations: MyRegistration[];
  registrationsUnavailable: boolean;
  consentByKey: Map<string, LoadResult<SquadConsentStatus | null>>;
  now: Date;
}) {
  const isLeader = squad.role === "leader";
  const full = squad.members.length >= SQUAD_SIZE;

  return (
    <Panel id={`squad-${squad.team_id}`} title={squad.name} eyebrow={isLeader ? "You lead this squad" : "You are a member"} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill tone={isLeader ? "purple" : "muted"}>{isLeader ? "Leader" : "Member"}</StatusPill>
        <span className="text-sm text-mist">
          {squad.members.length} of {SQUAD_SIZE} players
        </span>
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="font-display text-lg font-bold uppercase">Roster</h3>
        <RosterList members={squad.members} label={`Roster for ${squad.name}`} />
      </div>

      {isLeader ? (
        <div className="flex flex-col gap-4 border-t border-line pt-5">
          <h3 className="font-display text-lg font-bold uppercase">Invite a player</h3>
          {full ? (
            <InfoNote>Your squad is full: four players. Nobody else can join.</InfoNote>
          ) : (
            <>
              {squad.invitations.length > 0 ? (
                <div>
                  <p className="text-sm text-mist">Waiting for a reply:</p>
                  <ul className="mt-2 flex flex-wrap gap-2" aria-label="Pending invitations">
                    {squad.invitations.map((i) => (
                      <li key={i.invitation_id}>
                        <StatusPill tone="muted">{i.public_id}</StatusPill>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <InviteForm teamId={squad.team_id} />
            </>
          )}
        </div>
      ) : null}

      <div className="flex flex-col gap-4 border-t border-line pt-5">
        <h3 className="font-display text-lg font-bold uppercase">Tournaments</h3>
        {tournamentsUnavailable ? (
          <ErrorPanel title="We couldn't load tournaments" body="Refresh the page to see this squad's registration status." />
        ) : squadTournaments.length === 0 ? (
          <p className="text-sm text-muted">No squad tournaments are published yet.</p>
        ) : (
          <ul className="grid gap-4">
            {squadTournaments.map((t) => (
              <li key={t.id}>
                <SquadTournamentRow
                  tournament={t}
                  squad={squad}
                  me={me}
                  isLeader={isLeader}
                  registrations={registrations}
                  registrationsUnavailable={registrationsUnavailable}
                  consent={consentByKey.get(`${t.id}:${squad.team_id}`)}
                  now={now}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

function SquadTournamentRow({
  tournament: t,
  squad,
  me,
  isLeader,
  registrations,
  registrationsUnavailable,
  consent,
  now,
}: {
  tournament: PublicTournament;
  squad: MySquad;
  me: string;
  isLeader: boolean;
  registrations: MyRegistration[];
  registrationsUnavailable: boolean;
  consent: LoadResult<SquadConsentStatus | null> | undefined;
  now: Date;
}) {
  const entry = registrations.find((r) => r.tournament_id === t.id && r.team_id === squad.team_id && r.status !== "withdrawn");
  const windowState = registrationWindow(t, now);

  return (
    <div className="flex flex-col gap-4 rounded-md border border-line bg-ink/40 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <FormatChip format="squad" />
        <TournamentStatusChip status={t.status} />
        <span className="font-display text-base font-bold uppercase">{t.title}</span>
      </div>

      {registrationsUnavailable ? (
        <InfoNote>We couldn&apos;t check this squad&apos;s registration right now. Refresh the page to try again.</InfoNote>
      ) : entry ? (
        <div className="flex flex-col gap-2">
          <StatusPill tone="blue">Squad registered</StatusPill>
          <p className="text-sm text-mist">Withdrawal is for the squad leader only, from My registrations, and is permanent.</p>
        </div>
      ) : windowState.kind !== "open" ? (
        <InfoNote>{closedMessage(windowState)}</InfoNote>
      ) : !consent || !consent.ok ? (
        <InfoNote>We couldn&apos;t load the members&apos; agreement right now. Refresh the page to try again.</InfoNote>
      ) : consent.data === null ? (
        <InfoNote>You are not a member of this squad.</InfoNote>
      ) : (
        <ConsentBlock
          tournament={t}
          squad={squad}
          status={consent.data}
          me={me}
          isLeader={isLeader}
        />
      )}
    </div>
  );
}

function ConsentBlock({
  tournament,
  squad,
  status,
  me,
  isLeader,
}: {
  tournament: PublicTournament;
  squad: MySquad;
  status: SquadConsentStatus;
  me: string;
  isLeader: boolean;
}) {
  const progress = consentProgress(status);
  const mine = status.members.find((m) => m.public_id === me);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-mist" aria-live="polite">
        {progress.ready
          ? "All four members have agreed to this registration."
          : `${SQUAD_SIZE - progress.missing} of ${SQUAD_SIZE} members have agreed. Every member must agree before the squad can register.`}
      </p>
      <ul className="grid gap-2 sm:grid-cols-2" aria-label={`Agreement for ${squad.name} in ${tournament.title}`}>
        {status.members.map((m) => (
          <li key={m.public_id} className="flex items-center justify-between gap-3 rounded-md border border-line px-3 py-2">
            <span className="min-w-0 truncate text-sm">
              <span className="font-display font-bold tracking-wider tabular-nums text-paper">{m.public_id}</span>
              <span className="text-mist"> · {m.free_fire_ign}</span>
            </span>
            <StatusPill tone={m.consented ? "blue" : "muted"}>{m.consented ? "Agreed" : "Waiting"}</StatusPill>
          </li>
        ))}
      </ul>

      {mine ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-mist">
            {mine.consented
              ? "You have agreed. You can withdraw your agreement until the squad is registered."
              : "Agree to let the squad enter this tournament with your details at registration."}
          </p>
          <ConsentForm tournamentId={tournament.id} teamId={squad.team_id} consented={mine.consented} />
        </div>
      ) : null}

      {isLeader ? (
        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <RegisterSquadForm tournamentId={tournament.id} teamId={squad.team_id} available={progress.ready} />
          {!progress.ready ? <InfoNote>Waiting for {progress.missing} more member{progress.missing === 1 ? "" : "s"} to agree.</InfoNote> : null}
        </div>
      ) : null}
    </div>
  );
}
