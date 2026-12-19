import { cn } from "@/lib/cn";

export function SectionHeader({
  eyebrow,
  title,
  description,
  action,
  className,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-5 md:flex-row md:items-end md:justify-between", className)}>
      <div className="max-w-2xl">
        <p className="font-display text-sm font-bold uppercase tracking-[0.22em] text-blue">{eyebrow}</p>
        <h2 className="mt-3 font-display text-4xl leading-[0.95] font-extrabold uppercase sm:text-5xl lg:text-6xl">
          {title}
        </h2>
        {description ? <p className="mt-4 text-base leading-relaxed text-mist sm:text-lg">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
