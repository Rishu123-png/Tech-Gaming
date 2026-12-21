import { StatusPill } from "@/components/dashboard/Panel";
import { InfoNote, formatIst } from "@/components/registration/display";
import { StartSquadWithdrawalForm, WithdrawalDecisionForm } from "@/components/registration/forms";
import { WITHDRAWAL_WARNING } from "@/lib/registration/rules";
import {
  DECISION_COPY,
  STATUS_COPY,
  START_BLOCK_MESSAGE,
  callerDecision,
  decisionCounts,
  decisionState,
  displayStatus,
  expiryPreview,
  requestSummary,
  showDecisionButtons,
  startBlock,
} from "@/lib/registration/withdrawal";
import type { MyRegistration, RosterMember, WithdrawalRequest } from "@/lib/registration/types";

/**
 * Squad withdrawal consent, as members see it. Server-rendered; the only client parts are the two forms.
 * Everything shown here is read from the database's own answers. Nothing here changes registration status.
 * Member identity uses Player IDs and in-game names only.
 */

export function SquadWithdrawalSection({
  entry,
  requests,
  requestsUnavailable,
  isLeader,
  leaderKnown,
  tournamentStatus,
  callerPublicId,
  now,
}: {
  entry: MyRegistration;
  requests: WithdrawalRequest[];
  requestsUnavailable: boolean;
  isLeader: boolean;
  leaderKnown: boolean;
  tournamentStatus: string | null;
  callerPublicId: string | null;
  now: Date;
}) {
  const sectionId = `squad-withdrawal-${entry.id}`;
  const block = startBlock({
    isLeader,
    entryStatus: entry.status,
    tournamentStatus: tournamentStatus ?? "unknown",
    registrationDeadline: entry.registration_deadline,
    requests,
    now,
  });

  const preview = expiryPreview(entry.registration_deadline, now);
  const sorted = [...requests].sort((a, b) => b.created_at.localeCompare(a.created_at));

  return (
    <section aria-labelledby={sectionId} className="flex flex-col gap-4 border-t border-line pt-4">
      <h3 id={sectionId} className="font-display text-base font-bold uppercase tracking-wide">
        Squad withdrawal
      </h3>
      <p className="text-sm leading-relaxed text-mist">{WITHDRAWAL_WARNING}</p>
      <InfoNote>Withdrawing a squad needs all four registered members to approve. A single decline cancels the request.</InfoNote>

      {requestsUnavailable || !leaderKnown ? (
        <InfoNote>We couldn&apos;t load the withdrawal status for this squad. Refresh the page to try again.</InfoNote>
      ) : (
        <>
          {isLeader ? (
            <StartSquadWithdrawalForm
              registrationId={entry.id}
              expiresBy={formatIst(preview?.toISOString() ?? null)}
              available={block === null}
            />
          ) : null}
          {block !== null && block !== "open-request" ? <InfoNote>{START_BLOCK_MESSAGE[block]}</InfoNote> : null}
        </>
      )}

      {requestsUnavailable ? null : sorted.length === 0 ? (
        <p className="text-sm text-mist">No withdrawal request has been started for this squad.</p>
      ) : (
        <ul className="flex flex-col gap-4" aria-label={`Withdrawal requests for ${entry.tournament_title}`}>
          {sorted.map((r) => (
            <li key={r.request_id}>
              <WithdrawalRequestCard request={r} roster={entry.roster} callerPublicId={callerPublicId} now={now} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function WithdrawalRequestCard({
  request,
  roster,
  callerPublicId,
  now,
}: {
  request: WithdrawalRequest;
  roster: RosterMember[];
  callerPublicId: string | null;
  now: Date;
}) {
  const status = displayStatus(request, now);
  const counts = decisionCounts(request);
  const mine = callerDecision(request, callerPublicId);
  const headingId = `withdrawal-request-${request.request_id}`;
  const canDecide = showDecisionButtons(request, now, callerPublicId);
  const listed = callerPublicId !== null && request.decisions.some((d) => d.public_id === callerPublicId);
  // Mounted for every listed member, so messages from a refused decision survive the refresh.
  const showDecisionForm = listed;
  const ignFor = (publicId: string) => roster.find((m) => m.public_id === publicId)?.free_fire_ign ?? null;

  return (
    <article aria-labelledby={headingId} className="flex flex-col gap-4 rounded-md border border-line bg-ink/40 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h4 id={headingId} className="font-display text-sm font-bold uppercase tracking-wide">
          Withdrawal request
        </h4>
        <StatusPill tone={status === "pending" ? "blue" : "muted"}>{STATUS_COPY[status].label}</StatusPill>
        {request.is_leader ? <span className="text-sm text-mist">Started by the squad leader</span> : null}
      </div>

      <p className="text-sm leading-relaxed text-mist">{requestSummary(request, now)}</p>

      <dl className="grid gap-2 text-sm text-mist sm:grid-cols-2">
        <div>
          <dt className="inline text-muted">Requested: </dt>
          <dd className="inline text-paper">{formatIst(request.created_at) ?? "Unknown"}</dd>
        </div>
        {status === "pending" || status === "expired" ? (
          <div>
            <dt className="inline text-muted">{status === "pending" ? "Expires: " : "Expired: "}</dt>
            <dd className="inline text-paper">{formatIst(request.expires_at) ?? "Unknown"}</dd>
          </div>
        ) : null}
        <div>
          <dt className="inline text-muted">Approvals: </dt>
          <dd className="inline text-paper">
            {counts.approved} of {counts.total}
          </dd>
        </div>
      </dl>

      <div>
        <h5 className="mb-2 text-sm font-semibold text-paper">Member decisions</h5>
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line" aria-label="Member decisions">
          {request.decisions.map((d) => {
            const state = decisionState(d.decision);
            const isYou = callerPublicId !== null && d.public_id === callerPublicId;
            return (
              <li key={d.public_id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <span className="text-paper">
                  <span className="font-mono">{d.public_id}</span>
                  {ignFor(d.public_id) ? <span className="text-mist"> · {ignFor(d.public_id)}</span> : null}
                  {isYou ? <span className="text-muted"> (you)</span> : null}
                </span>
                <span className={state === "declined" ? "text-live" : state === "approved" ? "text-blue" : "text-mist"}>
                  {DECISION_COPY[state]}
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      {showDecisionForm ? (
        <WithdrawalDecisionForm
          requestId={request.request_id}
          label={`Your decision on the withdrawal request for ${request.tournament_title}`}
          available={canDecide}
          answeredAs={mine}
        />
      ) : null}
    </article>
  );
}
