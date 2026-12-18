import { Clock } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Placeholder for an external destination that has not been confirmed yet.
 * Rendered as a non-interactive element so there is never a dead or fake link.
 */
export function PendingLink({
  label,
  className,
  variant = "pill",
}: {
  label: string;
  className?: string;
  variant?: "pill" | "block";
}) {
  return (
    <span
      role="link"
      aria-disabled="true"
      aria-label={`${label} — link coming soon`}
      className={cn(
        "inline-flex cursor-not-allowed items-center justify-center gap-2 rounded-md border border-dashed border-line-strong font-display font-bold uppercase tracking-wide text-muted",
        variant === "pill" ? "min-h-11 px-4 text-sm" : "min-h-12 px-5 text-base",
        className,
      )}
    >
      <Clock aria-hidden className="size-4" />
      {label}
      <span className="font-sans text-xs font-medium normal-case tracking-normal text-muted/80">· link coming soon</span>
    </span>
  );
}
