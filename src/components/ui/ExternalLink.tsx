import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Link to an external site. Opens in a new tab with noopener/noreferrer,
 * and announces the new-tab behaviour to screen readers.
 */
export function ExternalLink({
  href,
  children,
  className,
  showIcon = true,
}: {
  href: string;
  children: React.ReactNode;
  className?: string;
  showIcon?: boolean;
}) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn("group", className)}>
      {children}
      {showIcon ? (
        <ArrowUpRight aria-hidden className="size-4 shrink-0 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      ) : null}
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}
