"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { buttonClasses } from "@/components/ui/Button";
import { FieldError, FormAlert, TextField } from "@/components/auth/fields";
import { IDLE, type FormState } from "@/lib/auth/form-state";
import {
  grantSquadConsentAction,
  inviteToSquadAction,
  createSquadAction,
  registerSoloAction,
  registerSquadAction,
  requestSquadWithdrawalAction,
  respondToInvitationAction,
  respondToWithdrawalAction,
  revokeSquadConsentAction,
  withdrawRegistrationAction,
} from "@/app/actions/registration";
import { WITHDRAWAL_WARNING } from "@/lib/registration/rules";

/**
 * Client forms for registration. Each form calls a server action, which calls one RPC. The forms never
 * decide eligibility; they show the server's answer. A success message stays on screen because the
 * component stays mounted; only the action is disabled when it no longer applies.
 */

type PendingProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" };

function Pending({ children, className, variant = "primary", disabled, ...rest }: PendingProps) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending || disabled}
      aria-busy={pending || undefined}
      {...rest}
      className={buttonClasses(variant, "md", cn("min-h-11 disabled:cursor-wait disabled:opacity-70", className))}
    >
      {pending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
      <span>{pending ? "Please wait…" : children}</span>
    </button>
  );
}

function Feedback({ state }: { state: FormState }) {
  if (state.status === "idle") return null;
  if (state.status === "error" && state.fieldErrors) {
    const first = Object.entries(state.fieldErrors)[0];
    return (
      <div className="flex flex-col gap-3">
        {state.message ? <FormAlert status="error" message={state.message} /> : null}
        {first ? <FieldError message={first[1]} /> : null}
      </div>
    );
  }
  return state.message ? <FormAlert status={state.status === "success" ? "success" : "error"} message={state.message} /> : null;
}

/**
 * Stays mounted while `available` changes, so a success message is not lost when the entry moves
 * to "already entered". Only the button is gated; the database still decides.
 */
export function SoloRegisterForm({ tournamentId, available }: { tournamentId: string; available: boolean }) {
  const [state, action] = useActionState(registerSoloAction, IDLE);
  return (
    <form action={action} className="flex flex-col gap-3" aria-label="Register solo">
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <Pending className="w-full sm:w-auto" disabled={!available}>
        {available ? "Register solo" : "Not available"}
      </Pending>
      <Feedback state={state} />
    </form>
  );
}

/** Two steps: the player opens the confirmation, ticks it, and then confirms. The server re-checks everything. */
export function WithdrawForm({
  registrationId,
  title,
  available,
  unavailableMessage,
}: {
  registrationId: string;
  title: string;
  available: boolean;
  unavailableMessage: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(withdrawRegistrationAction, IDLE);
  const headingId = `withdraw-${registrationId}`;

  if (!available) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm leading-relaxed text-mist">{unavailableMessage}</p>
        <Feedback state={state} />
      </div>
    );
  }

  if (!open) {
    return (
      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={buttonClasses("ghost", "md", "min-h-11 w-full border border-live/40 text-paper hover:border-live sm:w-auto")}
        >
          Withdraw entry
        </button>
        <Feedback state={state} />
      </div>
    );
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4 rounded-md border border-live/40 bg-live/5 p-4">
      <h3 id={headingId} className="font-display text-lg font-bold uppercase">
        Withdraw from {title}?
      </h3>
      <p className="text-sm leading-relaxed text-mist">{WITHDRAWAL_WARNING}</p>
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="registrationId" value={registrationId} />
        <label className="flex min-h-11 items-start gap-3 text-[15px] leading-relaxed text-paper">
          <input name="confirm" value="yes" type="checkbox" required className="mt-1 size-5 shrink-0 accent-live" />
          <span>I understand that withdrawal is permanent and I cannot re-enter this tournament.</span>
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Pending variant="primary" className="bg-live hover:bg-live/90">
            Confirm withdrawal
          </Pending>
          <button type="button" onClick={() => setOpen(false)} className={buttonClasses("secondary", "md", "min-h-11")}>
            Keep my entry
          </button>
        </div>
        <Feedback state={state} />
      </form>
    </section>
  );
}

export function CreateSquadForm() {
  const [state, action] = useActionState(createSquadAction, IDLE);
  return (
    <form action={action} className="flex flex-col gap-4" aria-label="Create a squad">
      <TextField
        name="name"
        label="Squad name"
        autoComplete="off"
        maxLength={64}
        hint="2 to 32 characters: letters, numbers, spaces, dots, underscores or hyphens."
        error={state.fieldErrors?.name}
        defaultValue={state.values?.name}
      />
      <div>
        <Pending>Create squad</Pending>
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function InviteForm({ teamId }: { teamId: string }) {
  const [state, action] = useActionState(inviteToSquadAction, IDLE);
  return (
    <form action={action} className="flex flex-col gap-4" aria-label="Invite a player">
      <input type="hidden" name="teamId" value={teamId} />
      <TextField
        name="playerId"
        label="Player ID"
        autoComplete="off"
        spellCheck={false}
        placeholder="TG-123456"
        hint="Ask your teammate for their Player ID. Invitations expire after seven days."
        error={state.fieldErrors?.playerId}
      />
      <div>
        <Pending>Send invitation</Pending>
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function InvitationDecisionForm({ invitationId }: { invitationId: string }) {
  const [state, action] = useActionState(respondToInvitationAction, IDLE);
  return (
    <form action={action} className="flex flex-col gap-3" aria-label="Respond to invitation">
      <input type="hidden" name="invitationId" value={invitationId} />
      <div className="flex flex-col gap-3 sm:flex-row">
        <Pending name="decision" value="accept" className="sm:w-auto">
          Accept
        </Pending>
        <Pending name="decision" value="decline" variant="secondary" className="sm:w-auto">
          Decline
        </Pending>
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function RegisterSquadForm({ tournamentId, teamId, available }: { tournamentId: string; teamId: string; available: boolean }) {
  const [state, action] = useActionState(registerSquadAction, IDLE);
  return (
    <form action={action} className="flex flex-col gap-3" aria-label="Register your squad">
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <input type="hidden" name="teamId" value={teamId} />
      <Pending className="w-full sm:w-auto" disabled={!available}>
        {available ? "Register squad" : "Waiting for all four members"}
      </Pending>
      <Feedback state={state} />
    </form>
  );
}

/** One member's consent for one squad's entry. The button shows the action that will happen. */
export function ConsentForm({ tournamentId, teamId, consented }: { tournamentId: string; teamId: string; consented: boolean }) {
  const [state, action] = useActionState(consented ? revokeSquadConsentAction : grantSquadConsentAction, IDLE);
  return (
    <form action={action} className="flex flex-col gap-3" aria-label={consented ? "Withdraw my consent" : "Agree to this squad's registration"}>
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <input type="hidden" name="teamId" value={teamId} />
      <Pending variant={consented ? "secondary" : "primary"} className="w-full sm:w-auto">
        {consented ? "Withdraw my consent" : "I agree to this registration"}
      </Pending>
      <Feedback state={state} />
    </form>
  );
}

/**
 * Leader starts a squad withdrawal request. Two steps, like the solo withdrawal: the leader reads what the
 * request means and when it expires, ticks the confirmation, then sends it. The database checks everything again.
 */
export function StartSquadWithdrawalForm({
  registrationId,
  expiresBy,
  available,
}: {
  registrationId: string;
  expiresBy: string | null;
  /** False once a request is open. The component stays mounted so its success message survives the refresh. */
  available: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(requestSquadWithdrawalAction, IDLE);
  const headingId = `start-withdrawal-${registrationId}`;
  const sent = state.status === "success";

  // Stays mounted for the leader, so an error after a refresh (for example, the tournament closing) is still shown.
  if (!available || !open || sent) {
    return (
      <div className="flex flex-col gap-3">
        {available && !sent ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className={buttonClasses("ghost", "md", "min-h-11 w-full border border-live/40 text-paper hover:border-live sm:w-auto")}
          >
            Start withdrawal request
          </button>
        ) : null}
        <Feedback state={state} />
      </div>
    );
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4 rounded-md border border-live/40 bg-live/5 p-4">
      <h3 id={headingId} className="font-display text-lg font-bold uppercase">
        Start a withdrawal request?
      </h3>
      <p className="text-sm leading-relaxed text-mist">
        Withdrawing a squad is permanent. It needs approval from all four registered members, and you are one of them. Any member who declines cancels the request.
      </p>
      <p className="text-sm leading-relaxed text-mist">
        This request expires{" "}
        {expiresBy ? <time className="font-semibold text-paper">{expiresBy}</time> : "at the registration deadline"}. If all four members have not approved by then, the squad stays registered. The final expiry is set when you send the request.
      </p>
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="registrationId" value={registrationId} />
        <label className="flex min-h-11 items-start gap-3 text-[15px] leading-relaxed text-paper">
          <input name="confirm" value="yes" type="checkbox" required className="mt-1 size-5 shrink-0 accent-live" />
          <span>I understand all four members must approve, and that a withdrawn squad cannot be restored or re-entered.</span>
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Pending className="bg-live hover:bg-live/90" disabled={sent}>
            Send withdrawal request
          </Pending>
          <button type="button" onClick={() => setOpen(false)} className={buttonClasses("secondary", "md", "min-h-11")}>
            Not now
          </button>
        </div>
        <Feedback state={state} />
      </form>
    </section>
  );
}

/**
 * One member's decision. Approve and Decline share one form, so the server gets one request id and one
 * decision. After a successful answer both buttons stay disabled, and the page refresh removes them.
 */
export function WithdrawalDecisionForm({
  requestId,
  label,
  available,
  answeredAs,
}: {
  requestId: string;
  label: string;
  /** True only while the database would accept a decision from this member. */
  available: boolean;
  /** The member's recorded decision, shown in place of the buttons. */
  answeredAs: "approve" | "decline" | null;
}) {
  const [state, action] = useActionState(respondToWithdrawalAction, IDLE);
  const answered = state.status === "success";
  const showButtons = available && !answered;
  // Mounted while the caller is a member, so an error or success after a refresh still reaches the screen.
  // Nothing is drawn when there is nothing to say; the component instance (and its state) stays mounted.
  if (!showButtons && !answeredAs && state.status === "idle") return null;
  return (
    <form action={action} aria-label={label} className="flex flex-col gap-3">
      <input type="hidden" name="requestId" value={requestId} />
      {showButtons ? (
        <div className="flex flex-col gap-3 sm:flex-row">
          <Pending name="decision" value="approve" className="sm:w-auto">
            Approve withdrawal
          </Pending>
          <Pending name="decision" value="decline" variant="secondary" className="sm:w-auto">
            Decline withdrawal
          </Pending>
        </div>
      ) : null}
      {!showButtons && answeredAs && !answered ? (
        <p className="text-sm text-mist">You {answeredAs === "approve" ? "approved" : "declined"} this request.</p>
      ) : null}
      <Feedback state={state} />
    </form>
  );
}
