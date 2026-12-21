"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { buildQuery } from "@/lib/admin/filters";
import { REGISTRATION_STATUS_LABELS, TOURNAMENT_STATUS_LABELS, type RegistrationStatus, type TournamentStatus } from "@/lib/admin/constants";

export const ADMIN_LINKS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/tournaments", label: "Tournaments" },
  { href: "/admin/registrations", label: "Registrations" },
  { href: "/admin/organisers", label: "Organisers" },
  { href: "/admin/audit", label: "Audit log" },
] as const;

/** Section navigation. Wraps on small screens; the active section is marked for assistive technology. */
export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin sections" className="border-b border-line">
      <ul className="grid grid-cols-2 gap-2 py-3 sm:grid-cols-5">
        {ADMIN_LINKS.map((item) => {
          const active = item.href === "/admin" ? pathname === "/admin" : pathname.startsWith(item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-12 items-center justify-center rounded-md border px-3 py-2 text-center font-display text-sm font-bold uppercase tracking-wide transition-[background-color,border-color,color] duration-200 sm:text-base",
                  active ? "border-purple bg-purple text-white" : "border-line-strong bg-panel text-mist hover:border-blue hover:text-paper",
                )}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="font-display text-xs font-bold uppercase tracking-[0.2em] text-blue">{eyebrow}</p>
        <h1 className="mt-2 font-display text-4xl font-extrabold uppercase sm:text-5xl">{title}</h1>
        {description ? <p className="mt-3 max-w-3xl text-base leading-relaxed text-mist">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-3">{actions}</div> : null}
    </div>
  );
}

const TONES = {
  neutral: "text-paper",
  blue: "text-blue",
  purple: "text-purple-soft",
  live: "text-live",
  muted: "text-mist",
} as const;

export function StatCard({
  label,
  value,
  hint,
  tone = "neutral",
}: {
  label: string;
  value: number | string;
  hint?: string;
  tone?: keyof typeof TONES;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-panel p-5 shadow-card">
      <dt className="font-display text-xs font-bold uppercase tracking-[0.16em] text-muted">{label}</dt>
      <dd className={cn("font-display text-4xl font-extrabold tabular-nums", TONES[tone])}>{value}</dd>
      {hint ? <p className="text-sm text-muted">{hint}</p> : null}
    </div>
  );
}

/** Horizontal bars. Widths are proportional to real counts; an all-zero set shows an explicit empty state. */
export function DistributionBars({
  title,
  items,
  emptyText,
}: {
  title: string;
  items: { label: string; value: number; tone: "blue" | "purple" | "live" | "muted" }[];
  emptyText: string;
}) {
  const total = items.reduce((sum, i) => sum + i.value, 0);
  const max = Math.max(0, ...items.map((i) => i.value));
  const barTone = { blue: "bg-blue", purple: "bg-purple", live: "bg-live", muted: "bg-mist" } as const;
  return (
    <section aria-labelledby={`${title.replace(/\s+/g, "-").toLowerCase()}-dist`} className="rounded-lg border border-line bg-panel p-5 shadow-card sm:p-6">
      <h2 id={`${title.replace(/\s+/g, "-").toLowerCase()}-dist`} className="font-display text-xl font-bold uppercase">
        {title}
      </h2>
      {total === 0 ? (
        <p className="mt-4 rounded-md border border-dashed border-line-strong px-4 py-6 text-center text-mist">{emptyText}</p>
      ) : (
        <ul className="mt-5 flex flex-col gap-4">
          {items.map((item) => {
            const pct = max > 0 ? Math.round((item.value / max) * 100) : 0;
            return (
              <li key={item.label} className="grid grid-cols-[7rem_1fr_3rem] items-center gap-3 text-sm sm:grid-cols-[9rem_1fr_3.5rem]">
                <span className="font-semibold text-mist">{item.label}</span>
                <span className="h-3 overflow-hidden rounded-sm bg-ink-raised" aria-hidden>
                  <span className={cn("block h-full rounded-sm", barTone[item.tone])} style={{ width: `${pct}%` }} />
                </span>
                <span className="text-right font-display text-base font-bold tabular-nums text-paper">{item.value}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const TOURNAMENT_TONE: Record<TournamentStatus, string> = {
  draft: "border-line-strong bg-panel-raised text-mist",
  upcoming: "border-blue/40 bg-blue/10 text-blue",
  live: "border-live/50 bg-live/10 text-live",
  completed: "border-line-strong bg-panel-raised text-paper",
  cancelled: "border-live/30 bg-panel-raised text-live/80",
};

const REGISTRATION_TONE: Record<RegistrationStatus, string> = {
  submitted: "border-blue/40 bg-blue/10 text-blue",
  confirmed: "border-purple/50 bg-purple/10 text-purple-soft",
  rejected: "border-live/40 bg-live/10 text-live",
  withdrawn: "border-line-strong bg-panel-raised text-mist",
};

export function TournamentStatusChip({ status }: { status: TournamentStatus }) {
  return (
    <span className={cn("inline-flex items-center rounded-sm border px-2 py-0.5 font-display text-xs font-bold uppercase tracking-wider", TOURNAMENT_TONE[status])}>
      {TOURNAMENT_STATUS_LABELS[status]}
    </span>
  );
}

export function RegistrationStatusChip({ status }: { status: RegistrationStatus }) {
  return (
    <span className={cn("inline-flex items-center rounded-sm border px-2 py-0.5 font-display text-xs font-bold uppercase tracking-wider", REGISTRATION_TONE[status])}>
      {REGISTRATION_STATUS_LABELS[status]}
    </span>
  );
}

export function FormatTag({ format }: { format: "solo" | "squad" }) {
  return (
    <span className="inline-flex items-center rounded-sm border border-line-strong px-2 py-0.5 font-display text-xs font-bold uppercase tracking-wider text-mist">
      {format === "squad" ? "Squad" : "Solo"}
    </span>
  );
}

/** Previous / next links that keep the current filters. Real links, so they work without JavaScript. */
export function Pagination({
  basePath,
  params,
  page,
  hasNext,
  total,
  pageSize,
}: {
  basePath: string;
  params: Record<string, string | number | null | undefined>;
  page: number;
  hasNext: boolean;
  total?: number;
  pageSize: number;
}) {
  const hasPrev = page > 1;
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = total !== undefined ? Math.min(page * pageSize, total) : undefined;
  const linkClass =
    "inline-flex min-h-11 items-center gap-2 rounded-md border border-line-strong bg-panel px-4 font-display text-sm font-bold uppercase tracking-wide text-paper hover:border-blue hover:text-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue";
  const disabledClass = "inline-flex min-h-11 items-center gap-2 rounded-md border border-line px-4 font-display text-sm font-bold uppercase tracking-wide text-muted/60";
  return (
    <nav aria-label="Pagination" className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-mist" aria-live="polite">
        {total !== undefined && last !== undefined ? (
          total === 0 ? (
            "No results"
          ) : (
            <>
              Showing <span className="font-semibold text-paper tabular-nums">{first}–{last}</span> of{" "}
              <span className="font-semibold text-paper tabular-nums">{total}</span>
            </>
          )
        ) : (
          <>
            Page <span className="font-semibold text-paper tabular-nums">{page}</span>
          </>
        )}
      </p>
      <div className="flex gap-3">
        {hasPrev ? (
          <Link className={linkClass} href={`${basePath}${buildQuery({ ...params, page: page - 1 })}`} rel="prev">
            <ChevronLeft aria-hidden className="size-4" /> Previous
          </Link>
        ) : (
          <span aria-disabled="true" className={disabledClass}>
            <ChevronLeft aria-hidden className="size-4" /> Previous
          </span>
        )}
        {hasNext ? (
          <Link className={linkClass} href={`${basePath}${buildQuery({ ...params, page: page + 1 })}`} rel="next">
            Next <ChevronRight aria-hidden className="size-4" />
          </Link>
        ) : (
          <span aria-disabled="true" className={disabledClass}>
            Next <ChevronRight aria-hidden className="size-4" />
          </span>
        )}
      </div>
    </nav>
  );
}

export const selectClass =
  "min-h-12 w-full rounded-md border border-line-strong bg-ink px-3 font-body text-base text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue";

export const inputClass =
  "min-h-12 w-full rounded-md border border-line-strong bg-ink px-3 font-body text-base text-paper placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue";

export function Notice({ title, body, footer }: { title: string; body: string; footer?: React.ReactNode }) {
  return (
    <section role="status" className="mx-auto flex max-w-2xl flex-col gap-4 rounded-lg border border-line bg-panel p-8 text-center shadow-card">
      <h1 className="font-display text-3xl font-extrabold uppercase">{title}</h1>
      <p className="text-base leading-relaxed text-mist">{body}</p>
      {footer}
    </section>
  );
}

export function LoadError({ message }: { message: string }) {
  return (
    <div role="alert" className="rounded-lg border border-live/50 bg-live/10 p-5 text-base text-paper">
      {message}
    </div>
  );
}
