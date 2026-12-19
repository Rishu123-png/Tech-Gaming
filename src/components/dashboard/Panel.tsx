import { cn } from "@/lib/cn";

export function Panel({
  title,
  eyebrow,
  children,
  className,
  id,
}: {
  title?: string;
  eyebrow?: string;
  children: React.ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} aria-labelledby={title ? `${id ?? "panel"}-title` : undefined} className={cn("rounded-lg border border-line bg-panel p-5 shadow-card sm:p-6", className)}>
      {title ? (
        <header className="mb-5">
          {eyebrow ? <p className="font-display text-xs font-bold uppercase tracking-[0.2em] text-blue">{eyebrow}</p> : null}
          <h2 id={`${id ?? "panel"}-title`} className="mt-1 font-display text-2xl font-bold uppercase">
            {title}
          </h2>
        </header>
      ) : null}
      {children}
    </section>
  );
}

export function DataRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-line py-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <dt className="text-[15px] text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-[15px] font-semibold text-paper [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

export function PlayerIdBadge({ publicId }: { publicId: string }) {
  return (
    <span className="inline-flex items-center gap-3 rounded-md border border-purple/50 bg-purple/10 px-4 py-2">
      <span className="font-display text-xs font-bold uppercase tracking-[0.18em] text-purple-soft">Player ID</span>
      <span className="font-display text-xl font-extrabold tracking-wider tabular-nums text-paper">{publicId}</span>
    </span>
  );
}

const pillTones = {
  blue: "border-blue/40 bg-blue/10 text-blue",
  purple: "border-purple/50 bg-purple/10 text-purple-soft",
  muted: "border-line-strong bg-panel-raised text-mist",
  live: "border-live/50 bg-live/10 text-live",
} as const;

export function StatusPill({ tone = "muted", children }: { tone?: keyof typeof pillTones; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-2 rounded-sm border px-2.5 py-1 font-display text-sm font-bold uppercase tracking-wider ${pillTones[tone]}`}>
      {children}
    </span>
  );
}
