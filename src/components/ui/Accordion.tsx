"use client";

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";

export interface AccordionItem {
  id: string;
  question: string;
  answer: string;
}

/** Expandable FAQ. Height animates with grid-template-rows so no measuring is needed. */
export function Accordion({ items, defaultOpenId }: { items: AccordionItem[]; defaultOpenId?: string }) {
  const [openId, setOpenId] = useState<string | null>(defaultOpenId ?? null);
  const baseId = useId();

  return (
    <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-panel">
      {items.map((item) => {
        const open = openId === item.id;
        const panelId = `${baseId}-${item.id}-panel`;
        const buttonId = `${baseId}-${item.id}-button`;
        return (
          <div key={item.id}>
            <h3>
              <button
                id={buttonId}
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => setOpenId(open ? null : item.id)}
                className="group flex min-h-14 w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors duration-200 hover:bg-panel-raised sm:px-6"
              >
                <span className={cn("font-display text-xl font-bold uppercase leading-tight tracking-wide sm:text-2xl", open ? "text-purple-soft" : "text-paper")}>
                  {item.question}
                </span>
                <ChevronDown
                  aria-hidden
                  className={cn(
                    "size-5 shrink-0 text-muted transition-transform duration-300 ease-out group-hover:text-paper",
                    open && "rotate-180 text-purple-soft",
                  )}
                />
              </button>
            </h3>
            <div
              id={panelId}
              role="region"
              aria-labelledby={buttonId}
              inert={!open}
              className={cn(
                "grid transition-[grid-template-rows,opacity] duration-300 ease-out",
                open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
              )}
            >
              <div className="overflow-hidden">
                <p className="px-5 pb-6 text-base leading-relaxed text-mist sm:px-6 sm:text-lg">{item.answer}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
