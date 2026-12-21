import Link from "next/link";
import { cn } from "@/lib/cn";

/** The TECH GAMER mark: an angled frame, a blue chevron and a paper bar. */
/** markId must be unique per page: header and footer each render the mark, and duplicate ids are invalid HTML. */
export function LogoMark({ className, markId = "tg-mark" }: { className?: string; markId?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={cn("size-9 shrink-0", className)}>
      <defs>
        <linearGradient id={markId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#b48cff" />
          <stop offset="1" stopColor="#8e4dff" />
        </linearGradient>
      </defs>
      <path d="M14 6h36l8 8v36l-8 8H14l-8-8V14z" fill="#050508" />
      <path d="M14 6h36l8 8v36l-8 8H14l-8-8V14z" fill="none" stroke={`url(#${markId})`} strokeWidth="3" />
      <path d="M19 22l13 10 13-10" fill="none" stroke="#22b8ff" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" />
      <path d="M19 38h26" stroke="#f3f3f8" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ className, onNavigate, markId }: { className?: string; onNavigate?: () => void; markId?: string }) {
  return (
    <Link
      href="/"
      aria-label="TECH GAMER home"
      onClick={onNavigate}
      className={cn("group inline-flex min-h-11 items-center gap-2.5 rounded-sm", className)}
    >
      <LogoMark markId={markId} />
      {/* Below 240 CSS px (200% zoom on a 390 px phone is 195) the wordmark is screen-reader-only; the link keeps its name. */}
      <span className="font-display text-2xl leading-none font-extrabold tracking-[0.04em] whitespace-nowrap uppercase max-[239px]:sr-only">
        Tech<span className="text-purple-soft"> Gamer</span>
      </span>
    </Link>
  );
}
