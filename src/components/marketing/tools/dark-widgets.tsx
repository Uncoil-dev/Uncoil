"use client";

import { useId, type ReactNode } from "react";

/** Dark-site building blocks for the interactive tool widgets: black panels, 2px cream rules, hard offset shadows, one yellow result. */

export const dLabel = "font-mono text-[11px] uppercase tracking-[0.1em] text-[#eceae3]/80";
export const dBox = "border-2 border-[#eceae3]/35 bg-[#090909] text-[#eceae3] focus-within:border-[#f4d44d] focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#f4d44d]";
export const dButton = "inline-flex min-h-11 items-center border-2 border-[#eceae3] px-4 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3] transition-colors hover:bg-[#eceae3] hover:text-[#090909] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-[#eceae3]";
export const dGhost = "min-h-11 px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/70 underline decoration-[#f4d44d] decoration-2 underline-offset-4 hover:text-[#eceae3] disabled:opacity-40";
export const dLink = "underline decoration-[#f4d44d] decoration-2 underline-offset-4 hover:bg-[#f4d44d] hover:text-[#090909]";
export const dTh = "whitespace-nowrap border-b-2 border-[#eceae3]/35 px-3 py-2.5 text-left font-mono text-[10px] font-normal uppercase tracking-[0.12em] text-[#eceae3]/65";
export const dTd = "border-b border-[#eceae3]/15 px-3 py-2.5 align-top font-mono text-[13px]";

/** The frame around a whole widget: its own black panel, so it reads the same on any page background. */
export function ToolPanel({ children, label }: { children: ReactNode; label: string }) {
  return (
    <section aria-label={label} className="min-w-0 border-2 border-[#eceae3] bg-[#090909] p-4 text-[#eceae3] shadow-[8px_8px_0_#eceae3] sm:p-6 md:p-8 [&_a]:text-inherit">
      {children}
    </section>
  );
}

export function DCaption({ children }: { children: ReactNode }) {
  return <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#f4d44d]">{children}</p>;
}

export function DTextArea({ label, value, onChange, placeholder, rows = 12, hint }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; hint?: ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={dLabel}>{label}</label>
      <div className={`mt-2 ${dBox}`}>
        <textarea
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          rows={rows}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          className="block w-full resize-y bg-transparent p-3 font-mono text-[13px] leading-6 text-[#eceae3] outline-none placeholder:text-[#eceae3]/40"
        />
      </div>
      {hint ? <div className="mt-2 text-xs leading-5 text-[#eceae3]/60">{hint}</div> : null}
    </div>
  );
}

export function DNumberField({ label, hint, value, onChange, step = 1, suffix, min = 0 }: { label: string; hint?: string; value: number; onChange: (v: number) => void; step?: number; suffix?: string; min?: number }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={dLabel}>{label}</label>
      <div className={`mt-2 flex items-center ${dBox}`}>
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={min}
          step={step}
          value={Number.isFinite(value) ? value : 0}
          onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className="min-h-11 min-w-0 flex-1 bg-transparent px-3 font-mono text-sm text-[#eceae3] outline-none"
        />
        {suffix ? <span className="pr-3 font-mono text-xs text-[#eceae3]/55">{suffix}</span> : null}
      </div>
      {hint ? <p id={`${id}-hint`} className="mt-1.5 text-xs leading-5 text-[#eceae3]/55">{hint}</p> : null}
    </div>
  );
}

/** One result tile. Pass `focus` on the single tile that carries the answer: it is the only yellow on the widget. */
export function DStat({ label, value, note, focus = false }: { label: string; value: string; note?: string; focus?: boolean }) {
  return (
    <div className={`p-5 ${focus ? "bg-[#f4d44d] text-[#090909]" : "bg-[#090909] text-[#eceae3]"}`}>
      <p className={`font-mono text-[10px] uppercase tracking-[0.16em] ${focus ? "text-[#090909]/70" : "text-[#eceae3]/60"}`}>{label}</p>
      <p className="mt-3 break-words font-pixel text-[clamp(1.5rem,3vw,2.4rem)] leading-none tracking-[-0.06em]">{value}</p>
      {note ? <p className={`mt-3 text-xs leading-5 ${focus ? "text-[#090909]/75" : "text-[#eceae3]/60"}`}>{note}</p> : null}
    </div>
  );
}

export function DStatGrid({ children, label }: { children: ReactNode; label: string }) {
  return <div role="region" aria-live="polite" aria-label={label} className="grid gap-0.5 border-2 border-[#eceae3] bg-[#eceae3] sm:grid-cols-2">{children}</div>;
}

const tagTone = {
  strong: "bg-[#eceae3] text-[#090909]",
  soft: "border border-[#eceae3]/50 text-[#eceae3]/80",
} as const;

export function DTag({ tone = "soft", children }: { tone?: keyof typeof tagTone; children: ReactNode }) {
  return <span className={`inline-block shrink-0 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.12em] ${tagTone[tone]}`}>{children}</span>;
}

export function DTableFrame({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="overflow-x-auto border-2 border-[#eceae3]/35 bg-[#090909]" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}

export function DEmpty({ children }: { children: ReactNode }) {
  return <p className="border-2 border-[#eceae3]/35 p-5 text-sm leading-6 text-[#eceae3]/75">{children}</p>;
}
