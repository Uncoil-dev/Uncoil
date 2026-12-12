"use client";

import { useEffect, useRef, useState } from "react";

export const daysLabel = (days: number) => (days === 1 ? "Last 24 hours" : `Last ${days} days`);

/**
 * The Tracing time-range button for pages whose data only comes in a few fixed windows:
 * one dropdown with the same look, listing just the windows the page's server accepts.
 */
export function DaysPicker({ value, options, onChange }: { value: number; options: readonly number[]; onChange: (days: number) => void }) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!wrapper.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);

  return (
    <div ref={wrapper} role="group" aria-label="Time range" className="relative">
      <button ref={trigger} type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((was) => !was)}
        className="flex h-8 items-center gap-2 rounded-md border border-[#262C35] bg-[#111418] px-2.5 font-mono text-xs text-[#C9CED6] hover:border-[#4A5260]">
        <svg aria-hidden="true" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><rect x="2" y="3" width="12" height="11" rx="1.5" /><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" /></svg>
        <span>{daysLabel(value)}</span>
        <span aria-hidden="true" className="text-[10px] text-[#6B7380]">▾</span>
      </button>
      {open ? (
        <ul role="menu" aria-label="Choose time range" className="absolute right-0 top-full z-40 mt-2 w-44 rounded-lg border border-[#262C35] bg-[#111418] p-2 shadow-2xl">
          {options.map((days) => (
            <li key={days} role="none">
              <button type="button" role="menuitemradio" aria-checked={days === value} onClick={() => { onChange(days); setOpen(false); trigger.current?.focus(); }}
                className={`w-full rounded px-2.5 py-1.5 text-left text-xs ${days === value ? "bg-[#F4D44D] font-medium text-[#0B0D10]" : "text-[#C9CED6] hover:bg-[#1A1F27]"}`}>{daysLabel(days)}</button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
