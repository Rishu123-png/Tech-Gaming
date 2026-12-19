import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Circle, ShieldCheck, Trophy } from "lucide-react";
import { getPlayerState } from "@/lib/auth/state";
import { profileCompletion } from "@/lib/account/queries";
import { formatDate } from "@/lib/account/format";
import { DataRow, Panel, StatusPill } from "@/components/dashboard/Panel";
import { buttonClasses } from "@/components/ui/Button";

export const metadata: Metadata = { title: "Overview" };

export default async function DashboardOverview() {
  const state = await getPlayerState();
  if (state.status !== "ready") return null; // The layout handles every other state.
  const { profile } = state;
  const completion = profileCompletion(profile);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-4xl font-extrabold uppercase sm:text-5xl">
          Welcome back, <span className="text-purple-soft">{profile.player_name}</span>
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-mist">
          Your account is set up. Keep your profile current so you are ready when tournament registration opens.
        </p>
      </div>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Panel id="player-id" eyebrow="Permanent" title="Player ID">
          <p className="font-display text-4xl font-extrabold tracking-wider tabular-nums text-paper">{profile.public_id}</p>
          <p className="mt-3 text-[15px] leading-relaxed text-mist">
            This ID never changes. It identifies you on TECH GAMER and in tournament records.
          </p>
        </Panel>

        <Panel id="verification" eyebrow="Account" title="Verification">
          <div className="flex flex-col gap-4">
            <StatusPill tone="blue">
              <ShieldCheck aria-hidden className="size-4" /> Email verified
            </StatusPill>
            <dl>
              <DataRow label="Account status" value={profile.account_status === "active" ? "Active" : "Suspended"} />
              <DataRow label="Member since" value={formatDate(profile.created_at)} />
            </dl>
          </div>
        </Panel>

        <Panel id="completion" eyebrow="Readiness" title="Profile completion" className="md:col-span-2 xl:col-span-1">
          <div className="flex items-end justify-between gap-4">
            <p className="font-display text-5xl font-extrabold tabular-nums">
              {completion.percent}
              <span className="text-2xl text-mist">%</span>
            </p>
            <p className="text-[15px] text-mist">
              {completion.done} of {completion.total} complete
            </p>
          </div>
          <div
            role="progressbar"
            aria-label="Profile completion"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={completion.percent}
            className="mt-4 h-2 overflow-hidden rounded-full bg-line"
          >
            <div className="h-full rounded-full bg-gradient-to-r from-purple to-blue transition-[width] duration-700 ease-out" style={{ width: `${completion.percent}%` }} />
          </div>
          <ul className="mt-5 flex flex-col gap-2.5">
            {completion.items.map((item) => (
              <li key={item.label} className="flex items-center gap-3 text-[15px] text-mist">
                {item.done ? (
                  <CheckCircle2 aria-hidden className="size-5 text-blue" />
                ) : (
                  <Circle aria-hidden className="size-5 text-muted" />
                )}
                <span className={item.done ? "text-paper" : undefined}>
                  {item.label}
                  {item.done ? <span className="sr-only"> (complete)</span> : <span className="sr-only"> (incomplete)</span>}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel title="Next steps" eyebrow="Your account">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-4">
            <Trophy aria-hidden className="mt-1 size-6 shrink-0 text-purple-soft" />
            <div>
              <p className="font-semibold text-paper">Tournament registration is not open yet.</p>
              <p className="mt-1 text-[15px] leading-relaxed text-mist">
                When it opens, Solo and Squad entries will appear under My Registrations. Keep your in-game details up to date until then.
              </p>
            </div>
          </div>
          <Link href="/dashboard/profile" className={buttonClasses("secondary", "md", "shrink-0")}>
            Review profile
          </Link>
        </div>
      </Panel>
    </div>
  );
}
