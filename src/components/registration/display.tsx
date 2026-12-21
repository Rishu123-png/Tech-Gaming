import { CalendarClock, Clock3, Users } from "lucide-react";
import { Panel, StatusPill } from "@/components/dashboard/Panel";
import { FormatBadge, StatusBadge, type BadgeTournamentStatus } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";
import { SLOTS_NOT_PUBLISHED, formatLabel } from "@/lib/registration/rules";
import type { RosterMember, TournamentStatus } from "@/lib/registration/types";

/** Dates are shown in India Standard Time, the platform's home timezone, so every page agrees. */
const dateTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function formatIst(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${dateTime.format(d)} IST`;
}

export function SectionHeading({ id, eyebrow, title, description }: { id: string; eyebrow?: string; title: string; description?: string }) {
  return (
    <div className="flex flex-col gap-2">
      {eyebrow ? <p className="font-display text-xs font-bold uppercase tracking-[0.2em] text-blue">{eyebrow}</p> : null}
      <h2 id={id} className="font-display text-2xl font-bold uppercase sm:text-3xl">
        {title}
      </h2>
      {description ? <p className="max-w-3xl text-[15px] leading-relaxed text-mist">{description}</p> : null}
    </div>
  );
}

export function FormatChip({ format }: { format: "solo" | "squad" }) {
  return <FormatBadge format={formatLabel(format)} />;
}

export function TournamentStatusChip({ status }: { status: BadgeTournamentStatus | TournamentStatus }) {
  return <StatusBadge status={status} />;
}

/** Plain facts about a tournament. Slots are never invented: the database has no capacity column. */
export function TournamentFacts({
  startsAt,
  deadline,
  format,
}: {
  startsAt: string | null;
  deadline: string | null;
  format: "solo" | "squad";
}) {
  const starts = formatIst(startsAt);
  const closes = formatIst(deadline);
  return (
    <dl className="grid gap-4 border-t border-line pt-4 sm:grid-cols-3">
      <div>
        <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
          <Users aria-hidden className="size-3.5" /> Format
        </dt>
        <dd className="mt-1 font-display text-lg font-bold uppercase">{format === "squad" ? "Squad · 4 players" : "Solo"}</dd>
      </div>
      <div>
        <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
          <Clock3 aria-hidden className="size-3.5" /> Registration closes
        </dt>
        <dd className="mt-1 text-[15px] text-paper">{closes ?? "Not set"}</dd>
      </div>
      <div>
        <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
          <CalendarClock aria-hidden className="size-3.5" /> Starts
        </dt>
        <dd className="mt-1 text-[15px] text-paper">{starts ?? "To be announced"}</dd>
      </div>
      <div className="sm:col-span-3">
        <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Slots</dt>
        <dd className="mt-1 text-[15px] text-mist">{SLOTS_NOT_PUBLISHED}</dd>
      </div>
    </dl>
  );
}

const roleLabel: Record<RosterMember["role"], string> = { solo: "Solo", leader: "Leader", member: "Member" };

export function RosterList({ members, label }: { members: RosterMember[]; label: string }) {
  if (members.length === 0) return <p className="text-sm text-muted">No roster yet.</p>;
  return (
    <ul aria-label={label} className="grid gap-2 sm:grid-cols-2">
      {members.map((m) => (
        <li key={m.public_id} className="flex min-w-0 items-center justify-between gap-3 rounded-md border border-line bg-ink/40 px-3 py-2">
          <span className="min-w-0">
            <span className="block font-display text-sm font-bold tracking-wider tabular-nums text-paper">{m.public_id}</span>
            <span className="block truncate text-sm text-mist">{m.free_fire_ign}</span>
          </span>
          <StatusPill tone={m.role === "leader" ? "purple" : "muted"}>{roleLabel[m.role]}</StatusPill>
        </li>
      ))}
    </ul>
  );
}

export function ErrorPanel({ title, body }: { title: string; body: string }) {
  return (
    <div role="alert" className="rounded-lg border border-live/40 bg-live/10 p-5 text-paper">
      <p className="font-display text-lg font-bold uppercase">{title}</p>
      <p className="mt-2 text-[15px] leading-relaxed text-mist">{body}</p>
    </div>
  );
}

export function InfoNote({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn("rounded-md border border-line bg-ink/40 px-4 py-3 text-sm leading-relaxed text-mist", className)}>{children}</p>;
}

export function Card({ title, eyebrow, id, children }: { title?: string; eyebrow?: string; id?: string; children: React.ReactNode }) {
  return (
    <Panel id={id} title={title} eyebrow={eyebrow} className="flex h-full flex-col gap-5">
      {children}
    </Panel>
  );
}
