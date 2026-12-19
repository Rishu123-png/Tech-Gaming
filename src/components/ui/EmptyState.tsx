import { SearchX } from "lucide-react";
import { cn } from "@/lib/cn";

export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        "flex flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-line-strong bg-panel/60 px-6 py-14 text-center",
        className,
      )}
    >
      <span className="flex size-14 items-center justify-center rounded-full bg-ink text-blue">
        <SearchX aria-hidden className="size-6" />
      </span>
      <div className="max-w-md">
        <h3 className="font-display text-2xl font-bold uppercase">{title}</h3>
        <p className="mt-2 text-base leading-relaxed text-mist">{description}</p>
      </div>
      {action}
    </div>
  );
}
