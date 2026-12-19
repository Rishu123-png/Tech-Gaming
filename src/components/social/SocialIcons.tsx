import { cn } from "@/lib/cn";

/** Instagram glyph (original geometry; Lucide does not ship a brand Instagram icon). */
export function InstagramGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cn("size-5 shrink-0", className)}>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.2" cy="6.8" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Kick mark: a bold K inside a rounded square. */
export function KickGlyph({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("inline-flex size-5 shrink-0 items-center justify-center rounded-[4px] bg-paper font-display text-sm leading-none font-extrabold text-ink", className)}>
      K
    </span>
  );
}
