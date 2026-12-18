import Link from "next/link";
import { cn } from "@/lib/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost";
export type ButtonSize = "md" | "lg";

const base =
  "group inline-flex items-center justify-center gap-2.5 rounded-md font-display font-bold uppercase tracking-wide whitespace-nowrap transition-[background-color,border-color,color,transform,box-shadow] duration-200 ease-out active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-blue select-none";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-purple text-white hover:bg-purple-hover hover:shadow-glow-purple",
  secondary: "border border-line-strong bg-panel text-paper hover:border-blue hover:text-blue",
  ghost: "text-mist hover:text-paper",
};

const sizes: Record<ButtonSize, string> = {
  md: "min-h-12 px-5 text-base",
  lg: "min-h-[52px] px-7 text-lg",
};

export function buttonClasses(variant: ButtonVariant = "primary", size: ButtonSize = "md", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

interface ButtonProps {
  href: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  children: React.ReactNode;
  icon?: React.ReactNode;
  ariaLabel?: string;
}

/** Internal navigation button. Always renders a real link (never a dead `#`). */
export function ButtonLink({ href, variant, size, className, children, icon, ariaLabel }: ButtonProps) {
  return (
    <Link href={href} aria-label={ariaLabel} className={buttonClasses(variant, size, className)}>
      {children}
      {icon}
    </Link>
  );
}
