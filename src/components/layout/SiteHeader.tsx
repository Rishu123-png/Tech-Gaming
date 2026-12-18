"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { Container } from "@/components/ui/Container";
import { buttonClasses } from "@/components/ui/Button";
import { primaryNav } from "@/lib/navigation";
import { cn } from "@/lib/cn";

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [lastPathname, setLastPathname] = useState(pathname);

  // Close the mobile menu whenever the route changes (adjusting state during render, not in an effect).
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    setOpen(false);
  }

  // Close on Escape and lock background scroll while the mobile menu is open.

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-ink/95 backdrop-blur-sm supports-[backdrop-filter]:bg-ink/85">
      <Container as="nav" className="flex h-16 items-center justify-between gap-4 md:h-[72px]" aria-label="Main">
        <Logo />

        <ul className="hidden items-center gap-1 md:flex">
          {primaryNav.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative inline-flex min-h-11 items-center px-4 font-display text-base font-bold uppercase tracking-wide transition-colors hover:text-paper",
                    active ? "text-paper after:absolute after:inset-x-4 after:bottom-1 after:h-0.5 after:bg-purple" : "text-mist",
                  )}
                >
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>

        <div className="hidden items-center gap-3 md:flex">
          <Link href="/login" className={buttonClasses("ghost", "md")}>
            Login
          </Link>
          <Link href="/signup" className={buttonClasses("primary", "md")}>
            Sign Up
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="mobile-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          className="inline-flex size-12 items-center justify-center rounded-md border border-line-strong bg-panel text-paper transition-colors hover:border-blue hover:text-blue md:hidden"
        >
          {open ? <X aria-hidden className="size-6" /> : <Menu aria-hidden className="size-6" />}
        </button>
      </Container>

      {open ? (
        <div
          id="mobile-menu"
          className="fixed inset-x-0 top-16 bottom-0 z-40 overflow-y-auto overscroll-contain bg-ink md:hidden"
        >
          <Container className="flex min-h-full flex-col py-6">
            <ul className="flex flex-col divide-y divide-line border-y border-line">
              {primaryNav.map((item, i) => {
                const active = isActive(pathname, item.href);
                return (
                  <li key={item.href} className="animate-fade-up" style={{ animationDelay: `${i * 50}ms` }}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-14 items-center justify-between font-display text-3xl font-extrabold uppercase tracking-wide",
                        active ? "text-purple-soft" : "text-paper",
                      )}
                    >
                      {item.label}
                      <span aria-hidden className={cn("size-2 rounded-full", active ? "bg-purple" : "bg-transparent")} />
                    </Link>
                  </li>
                );
              })}
            </ul>

            <div className="mt-auto flex flex-col gap-3 pt-8 pb-4">
              <Link href="/signup" className={buttonClasses("primary", "lg", "w-full")}>
                Sign Up
              </Link>
              <Link href="/login" className={buttonClasses("secondary", "lg", "w-full")}>
                Login
              </Link>
              <p className="pt-3 text-center text-sm text-muted">Free entry · Solo & Squad formats</p>
            </div>
          </Container>
        </div>
      ) : null}
    </header>
  );
}
