"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

/** Organiser-only navigation. Platform administration links never appear here (Phase 3). */
export const ORGANISER_LINKS = [
  { href: "/organiser", label: "My tournaments" },
  { href: "/organiser/tournaments/new", label: "New tournament" },
] as const;

export function OrganiserNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Organiser sections" className="border-b border-line">
      <ul className="grid grid-cols-2 gap-2 py-3">
        {ORGANISER_LINKS.map((item) => {
          const active = item.href === "/organiser" ? pathname === "/organiser" : pathname.startsWith(item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-12 items-center justify-center rounded-md border px-3 py-2 text-center font-display text-sm font-bold uppercase tracking-wide transition-colors",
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
