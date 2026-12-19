"use client";

import { useId, useRef } from "react";
import { cn } from "@/lib/cn";

export interface TabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
}

/**
 * Accessible tab list (WAI-ARIA pattern): roving tabindex, arrow/Home/End keys.
 * The parent renders the matching panel and uses `panelId` for aria-controls.
 */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
  className,
  size = "md",
  panelId,
  layout = "inline",
}: {
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
  size?: "md" | "sm";
  /** id of the panel these tabs control. */
  panelId?: string;
  /** "grid" renders a 2-column grid on phones and an inline row from `sm` up. */
  layout?: "inline" | "grid";
}) {
  const baseId = useId();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  const focusAt = (index: number) => {
    const next = items[(index + items.length) % items.length];
    if (!next) return;
    onChange(next.id);
    refs.current[next.id]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn(
        "gap-1 rounded-lg border border-line bg-panel p-1",
        layout === "grid" ? "grid w-full grid-cols-2 sm:inline-flex sm:w-auto" : "inline-flex max-w-full flex-wrap",
        className,
      )}
    >
      {items.map((item, i) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            ref={(node) => {
              refs.current[item.id] = node;
            }}
            type="button"
            role="tab"
            id={`${baseId}-${item.id}`}
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") focusAt(i + 1);
              else if (e.key === "ArrowLeft") focusAt(i - 1);
              else if (e.key === "Home") focusAt(0);
              else if (e.key === "End") focusAt(items.length - 1);
              else return;
              e.preventDefault();
            }}
            className={cn(
              "relative inline-flex items-center gap-2 rounded-md font-display font-bold uppercase tracking-wide transition-[background-color,color,transform] duration-200 active:scale-[0.97]",
              size === "md" ? "min-h-11 justify-center px-4 text-base sm:px-5" : "min-h-10 justify-center px-3 text-sm",
              selected ? "bg-purple text-white shadow-glow-purple" : "text-mist hover:bg-panel-raised hover:text-paper",
            )}
          >
            {item.label}
            {typeof item.count === "number" ? (
              <span
                className={cn(
                  "rounded-sm px-1.5 py-0.5 font-sans text-xs tabular-nums normal-case tracking-normal",
                  selected ? "bg-white/20 text-white" : "bg-line text-muted",
                )}
              >
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
