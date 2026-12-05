import { useId, type ReactNode } from "react";

/** Dark building blocks shared by the cost widgets. Each widget sits on one black panel, with the headline number as the only yellow block. */

export const dLabel = "font-mono text-[11px] uppercase tracking-[0.1em] text-[#eceae3]";
export const dMuted = "text-[#eceae3]/60";
const fieldBox = "flex items-center border-2 border-[#eceae3]/35 bg-[#141414] transition-colors focus-within:border-[#f4d44d] hover:border-[#eceae3]/70";
export const dButton = "min-h-11 border-2 border-[#eceae3] px-5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3] transition-colors hover:bg-[#eceae3] hover:text-[#090909] disabled:opacity-40";
export const dGhost = "min-h-11 px-1 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/65 underline decoration-[#f4d44d] decoration-2 underline-offset-4 hover:text-[#eceae3]";

export function CostPanel({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div aria-label={label} className="border-2 border-[#090909] bg-[#090909] p-5 text-[#eceae3] shadow-[8px_8px_0_rgba(9,9,9,0.22)] sm:p-7 lg:p-9">
      {children}
    </div>
  );
}

export function DGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#f4d44d]">{title}</legend>
      <div className="mt-4 grid gap-5 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

export function DField({
  label,
  hint,
  value,
  onChange,
  step = 1,
  suffix,
  min = 0,
}: {
  label: string;
  hint?: string;
  value: number;
  onChange: (v: number) => void;
  step?: number;
  suffix?: string;
  min?: number;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={dLabel}>{label}</label>
      <div className={`mt-2 ${fieldBox}`}>
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={min}
          step={step}
          value={Number.isFinite(value) ? value : 0}
          onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className="min-h-12 min-w-0 flex-1 bg-transparent px-3 font-mono text-base text-[#eceae3] outline-none"
        />
        {suffix ? <span className="pr-3 font-mono text-xs text-[#eceae3]/55">{suffix}</span> : null}
      </div>
      {hint ? <p id={`${id}-hint`} className={`mt-1.5 text-xs leading-5 ${dMuted}`}>{hint}</p> : null}
    </div>
  );
}

/** One yellow block for the number that answers the visitor's question; the rest stay black. */
export function DMetric({ label, value, note, focal = false }: { label: string; value: string; note?: string; focal?: boolean }) {
  return (
    <div className={`min-w-0 p-5 ${focal ? "bg-[#f4d44d] text-[#090909]" : "border-2 border-[#eceae3]/25 text-[#eceae3]"}`}>
      <p className={`font-mono text-[10px] uppercase tracking-[0.16em] ${focal ? "text-[#090909]/70" : "text-[#eceae3]/60"}`}>{label}</p>
      <p className={`mt-3 break-words font-pixel leading-none tracking-[-0.06em] ${focal ? "text-[clamp(2.2rem,5vw,3.6rem)]" : "text-[clamp(1.6rem,3vw,2.3rem)]"}`}>{value}</p>
      {note ? <p className={`mt-3 text-xs leading-5 ${focal ? "text-[#090909]/75" : "text-[#eceae3]/60"}`}>{note}</p> : null}
    </div>
  );
}

export function DMetrics({ children, label, className = "sm:grid-cols-2" }: { children: ReactNode; label: string; className?: string }) {
  return <div role="region" aria-live="polite" aria-label={label} className={`grid gap-3 ${className}`}>{children}</div>;
}

export function DTable({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="overflow-x-auto border-2 border-[#eceae3]/25" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}

export const dTh = "whitespace-nowrap border-b-2 border-[#eceae3]/25 px-3 py-3 text-left font-mono text-[10px] font-normal uppercase tracking-[0.12em] text-[#eceae3]/60";
export const dTd = "border-b border-[#eceae3]/10 px-3 py-3 align-top font-mono text-[13px] text-[#eceae3]";
