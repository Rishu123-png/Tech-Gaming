"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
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
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close the mobile menu whenever the route changes (adjusting state during render, not in an effect).
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    setOpen(false);
  }

  // While open: focus moves into the menu, Tab and Shift+Tab cycle between the hamburger and the menu
  // links (so focus never reaches the page hidden behind the overlay), Escape closes it and returns focus,
  // and background scroll is locked.
  useEffect(() => {
    if (!open) return;
    const menuItems = () => {
      const links = menuRef.current?.querySelectorAll<HTMLElement>("a[href], button:not([disabled])") ?? [];
      return [menuButtonRef.current, ...Array.from(links)].filter((el): el is HTMLElement => el !== null);
    };
    menuItems()[1]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        menuButtonRef.current?.focus();
        return;
      }
      if (e.key === "Tab") {
        const items = menuItems();
        const idx = items.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey && (idx <= 0)) {
          e.preventDefault();
          items[items.length - 1]?.focus();
        } else if (!e.shiftKey && (idx === -1 || idx === items.length - 1)) {
          e.preventDefault();
          items[0]?.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-ink">
      <Container as="nav" className="flex h-16 items-center justify-between gap-4 lg:h-[72px]" aria-label="Main">
        <Logo />

        <ul className="hidden items-center gap-1 lg:flex">
          {primaryNav.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative inline-flex min-h-11 items-center px-4 font-display text-base font-bold uppercase tracking-wide transition-colors duration-200 hover:text-paper",
                    "after:absolute after:inset-x-4 after:bottom-1 after:h-0.5 after:origin-left after:bg-purple after:transition-transform after:duration-300 after:ease-out",
                    active ? "text-paper after:scale-x-100" : "text-mist after:scale-x-0 hover:after:scale-x-100 hover:after:bg-line-strong",
                  )}
                >
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>

        <div className="hidden items-center gap-3 lg:flex">
          <Link href="/login" className={buttonClasses("ghost", "md")}>
            Login
          </Link>
          <Link href="/signup" className={buttonClasses("primary", "md")}>
            Sign Up
          </Link>
        </div>

        <button
          type="button"
          ref={menuButtonRef}
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="mobile-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          className="inline-flex size-12 items-center justify-center rounded-md border border-line-strong bg-panel text-paper transition-[color,border-color,transform] duration-200 hover:border-blue hover:text-blue active:scale-95 lg:hidden"
        >
          <span className="relative block size-6">
            <Menu aria-hidden className={cn("absolute inset-0 size-6 transition-[opacity,transform] duration-300", open ? "scale-75 opacity-0" : "opacity-100")} />
            <X aria-hidden className={cn("absolute inset-0 size-6 transition-[opacity,transform] duration-300", open ? "opacity-100" : "scale-75 opacity-0")} />
          </span>
        </button>
      </Container>

      {/* Mobile menu stays mounted so opening and closing can animate; `inert` removes it from the tab order when closed. */}
      <div
        id="mobile-menu"
        ref={menuRef}
        inert={!open}
        className={cn(
          "fixed inset-x-0 top-16 bottom-0 z-40 overflow-y-auto overscroll-contain bg-ink transition-opacity duration-300 ease-out lg:hidden",
          open ? "visible opacity-100" : "invisible opacity-0",
        )}
      >
        <Container className="flex min-h-full flex-col py-6">
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {primaryNav.map((item, i) => {
              const active = isActive(pathname, item.href);
              return (
                <li
                  key={item.href}
                  className={cn("transition-[opacity,transform] duration-300 ease-out", open ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0")}
                  style={{ transitionDelay: open ? `${80 + i * 50}ms` : "0ms" }}
                >
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group flex min-h-14 items-center justify-between font-display text-3xl font-extrabold uppercase tracking-wide transition-colors duration-200",
                      active ? "text-purple-soft" : "text-paper hover:text-blue",
                    )}
                  >
                    {item.label}
                    <span aria-hidden className={cn("size-2 rounded-full transition-colors", active ? "bg-purple" : "bg-transparent group-hover:bg-blue")} />
                  </Link>
                </li>
              );
            })}
          </ul>

          <div
            className={cn("mt-auto flex flex-col gap-3 pt-8 pb-4 transition-[opacity,transform] duration-300 ease-out", open ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0")}
            style={{ transitionDelay: open ? "300ms" : "0ms" }}
          >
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
    </header>
  );
}
