import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { getPlayerState } from "@/lib/auth/state";
import { getMyRegistrations, getMySquads, getMyWithdrawalRequests, listPublicTournaments } from "@/lib/registration/queries";
import {
  WITHDRAWAL_WARNING,
  closedMessage,
  entryStatusLabel,
  registrationWindow,
  soloAvailability,
} from "@/lib/registration/rules";
import type { MyRegistration, PublicTournament, WithdrawalRequest } from "@/lib/registration/types";
import { SquadWithdrawalSection } from "@/components/registration/withdrawal";
import { EmptyState } from "@/components/ui/EmptyState";
import { ButtonLink } from "@/components/ui/Button";
import { Panel, StatusPill } from "@/components/dashboard/Panel";
import { SoloRegisterForm, WithdrawForm } from "@/components/registration/forms";
import {
  ErrorPanel,
  FormatChip,
  InfoNote,
  RosterList,
  SectionHeading,
  TournamentFacts,
  TournamentStatusChip,
  formatIst,
} from "@/components/registration/display";

export const metadata: Metadata = { title: "My Registrations" };

export default async function RegistrationsPage() {
  const state = await getPlayerState();
  if (state.status !== "ready") return null;

  const now = new Date();
  const [tournaments, registrations, requests, squads] = await Promise.all([
    listPublicTournaments(),
    getMyRegistrations(),
    getMyWithdrawalRequests(),
    getMySquads(),
  ]);
  const callerPublicId = state.profile.public_id;
  const tournamentStatusById = new Map(tournaments.ok ? tournaments.data.map((t) => [t.id, t.status]) : []);
  const squadRoleById = new Map(squads.ok ? squads.data.map((s) => [s.team_id, s.role]) : []);

  return (
    <div className="flex flex-col gap-10">
      <div>
        <h1 className="font-display text-4xl font-extrabold uppercase sm:text-5xl">My registrations</h1>
        <p className="mt-3 max-w-3xl text-base leading-relaxed text-mist">
          Enter solo tournaments here. Squad entries are made by the squad leader from{" "}
          <Link href="/dashboard/squads" className="-my-1 py-1 font-semibold text-blue underline-offset-4 hover:underline">
            My squads
          </Link>
          . Withdrawal is permanent.
        </p>
      </div>

      <section aria-labelledby="open-tournaments" className="flex flex-col gap-5">
        <SectionHeading id="open-tournaments" eyebrow="Tournaments" title="Open and upcoming" description="Only real, published tournaments are shown. Registration closes at the deadline shown on each card." />
        {!tournaments.ok ? (
          <ErrorPanel title="We couldn't load tournaments" body="Refresh the page in a moment. If it keeps happening, contact TECH GAMER support." />
        ) : tournaments.data.length === 0 ? (
          <EmptyState title="No tournaments are published yet" description="When TECH GAMER publishes a tournament, it appears here with its format and registration deadline." />
        ) : (
          <ul className="grid gap-5 lg:grid-cols-2">
            {tournaments.data.map((t) => (
              <li key={t.id}>
                <TournamentEntryCard tournament={t} registrations={registrations.ok ? registrations.data : []} registrationsUnavailable={!registrations.ok} now={now} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="my-entries" className="flex flex-col gap-5">
        <SectionHeading id="my-entries" eyebrow="Your entries" title="My entries" description="Each entry keeps the Player IDs, IGNs and roles from the moment it was made, so results stay accurate if details change later." />
        {!registrations.ok ? (
          <ErrorPanel title="We couldn't load your entries" body="Refresh the page in a moment. Your entries are unchanged." />
        ) : registrations.data.length === 0 ? (
          <EmptyState title="No entries yet" description="Register for a solo tournament above, or ask your squad leader to register your squad." />
        ) : (
          <ul className="grid gap-5">
            {registrations.data.map((r) => (
              <li key={r.id}>
                <EntryCard
                  entry={r}
                  now={now}
                  tournamentStatus={tournamentStatusById.get(r.tournament_id) ?? null}
                  isLeader={r.team_id ? squadRoleById.get(r.team_id) === "leader" : false}
                  leaderKnown={squads.ok}
                  requests={requests.ok ? requests.data.filter((w) => w.registration_id === r.id) : []}
                  requestsUnavailable={!requests.ok}
                  callerPublicId={callerPublicId}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <InfoNote>
        <span className="inline-flex items-start gap-2">
          <CalendarClock aria-hidden className="mt-0.5 size-4 shrink-0 text-blue" />
          <span>Times are shown in India Standard Time (IST). Your entry is final once the tournament is underway, and a withdrawn entry cannot be restored.</span>
        </span>
      </InfoNote>
    </div>
  );
}

function TournamentEntryCard({
  tournament: t,
  registrations,
  registrationsUnavailable,
  now,
}: {
  tournament: PublicTournament;
  registrations: MyRegistration[];
  registrationsUnavailable: boolean;
  now: Date;
}) {
  const headingId = `tournament-${t.id}`;
  const windowState = registrationWindow(t, now);
  const availability = soloAvailability(t, registrations, now);
  const squadEntry = registrations.find((r) => r.tournament_id === t.id && r.format === "squad" && r.status !== "withdrawn");
  const soloEntry = availability.kind === "already-entered" ? availability.registration : undefined;

  return (
    <Panel id={headingId} title={t.title} eyebrow={t.format === "squad" ? "Squad tournament" : "Solo tournament"} className="flex h-full flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <FormatChip format={t.format} />
        <TournamentStatusChip status={t.status} />
      </div>
      <TournamentFacts startsAt={t.starts_at} deadline={t.registration_deadline} format={t.format} />

      <div className="mt-auto flex flex-col gap-3">
        {registrationsUnavailable ? (
          <InfoNote>We couldn&apos;t check your existing entries, so registration is unavailable right now. Refresh the page to try again.</InfoNote>
        ) : t.format === "solo" ? (
          <>
            {soloEntry ? (
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill tone="blue">You&apos;re registered</StatusPill>
                <span className="text-sm text-mist">Entry status: {entryStatusLabel(soloEntry.status)}</span>
              </div>
            ) : null}
            <SoloRegisterForm tournamentId={t.id} available={availability.kind === "register-solo"} />
            {availability.kind === "closed" ? <InfoNote>{availability.message}</InfoNote> : null}
          </>
        ) : squadEntry ? (
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone="blue">Your squad is registered</StatusPill>
            <span className="text-sm text-mist">{squadEntry.team_name ?? "Squad"}</span>
          </div>
        ) : windowState.kind === "open" ? (
          <InfoNote>Squad tournament. Your squad leader registers the team from My squads, once all four members have agreed.</InfoNote>
        ) : (
          <InfoNote>{closedMessage(windowState)}</InfoNote>
        )}
        {t.format === "squad" && !registrationsUnavailable ? (
          <ButtonLink href="/dashboard/squads" variant="secondary" className="w-full sm:w-auto">
            Go to My squads
          </ButtonLink>
        ) : null}
      </div>
    </Panel>
  );
}

function EntryCard({
  entry: r,
  now,
  tournamentStatus,
  isLeader,
  leaderKnown,
  requests,
  requestsUnavailable,
  callerPublicId,
}: {
  entry: MyRegistration;
  now: Date;
  tournamentStatus: string | null;
  isLeader: boolean;
  leaderKnown: boolean;
  requests: WithdrawalRequest[];
  requestsUnavailable: boolean;
  callerPublicId: string | null;
}) {
  const withdrawn = r.status === "withdrawn";
  const deadlinePassed = r.registration_deadline ? now.getTime() >= new Date(r.registration_deadline).getTime() : false;
  // Solo entries only. Squad entries leave through four-member consent, shown in SquadWithdrawalSection.
  const notAvailableReason = withdrawn
    ? "This entry has been withdrawn. Withdrawal is permanent, and the entry cannot be restored."
    : deadlinePassed
      ? "Withdrawal is closed because the registration deadline has passed."
      : "Withdrawal isn't available for this entry right now. It is open only to the solo player, before the deadline, while the tournament is upcoming.";

  return (
    <Panel id={`entry-${r.id}`} title={r.tournament_title} eyebrow={r.format === "squad" ? "Squad entry" : "Solo entry"} className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <FormatChip format={r.format} />
        <StatusPill tone={withdrawn ? "muted" : "blue"}>{entryStatusLabel(r.status)}</StatusPill>
        {r.team_name ? <span className="text-sm text-mist">Squad: {r.team_name}</span> : null}
      </div>
      <dl className="grid gap-2 text-sm text-mist sm:grid-cols-2">
        <div>
          <dt className="inline text-muted">Entered: </dt>
          <dd className="inline text-paper">{formatIst(r.created_at) ?? "Unknown"}</dd>
        </div>
        <div>
          <dt className="inline text-muted">Registration closes: </dt>
          <dd className="inline text-paper">{formatIst(r.registration_deadline) ?? "Not set"}</dd>
        </div>
      </dl>
      <RosterList members={r.roster} label={`Roster for ${r.tournament_title}`} />
      {r.format === "squad" ? (
        <SquadWithdrawalSection
          entry={r}
          requests={requests}
          requestsUnavailable={requestsUnavailable}
          isLeader={isLeader}
          leaderKnown={leaderKnown}
          tournamentStatus={tournamentStatus}
          callerPublicId={callerPublicId}
          now={now}
        />
      ) : withdrawn ? (
        <InfoNote>{notAvailableReason}</InfoNote>
      ) : (
        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <p className="text-sm leading-relaxed text-mist">{WITHDRAWAL_WARNING}</p>
          <WithdrawForm
            registrationId={r.id}
            title={r.tournament_title}
            available={r.can_withdraw}
            unavailableMessage={notAvailableReason}
          />
        </div>
      )}
    </Panel>
  );
}
