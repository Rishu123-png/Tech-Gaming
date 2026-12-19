"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

export const DASHBOARD_LINKS = [
  { href: "/dashboard", label: "Overview" },
  { href: "/dashboard/profile", label: "My Profile" },
  { href: "/dashboard/registrations", label: "My Registrations" },
  { href: "/dashboard/squads", label: "My Squads" },
  { href: "/dashboard/performance", label: "Performance" },
  { href: "/dashboard/history", label: "History" },
] as const;

/** Section navigation. Wraps into a grid on mobile, so the page never scrolls sideways. */
export function DashboardNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Dashboard sections" className="border-b border-line">
      <ul className="grid grid-cols-2 gap-2 py-3 sm:grid-cols-3 lg:grid-cols-6">
        {DASHBOARD_LINKS.map((item) => {
          const active = item.href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-12 items-center justify-center rounded-md border px-3 py-2 text-center font-display text-sm font-bold uppercase tracking-wide transition-[background-color,border-color,color] duration-200 sm:text-base",
                  active
                    ? "border-purple bg-purple text-white"
                    : "border-line-strong bg-panel text-mist hover:border-blue hover:text-paper",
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
