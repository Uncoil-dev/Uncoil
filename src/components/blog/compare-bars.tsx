"use client";

import { useEffect, useRef, useState } from "react";

export type CompareRow = { label: string; value: number; display?: string; highlight?: boolean };

/** Before/after bars: each value as a share of the largest, drawn once when the figure scrolls into view. */
export function CompareBars({ title, caption, note, unit, rows }: { title: string; caption?: string; note?: string; unit?: string; rows: CompareRow[] }) {
  const ref = useRef<HTMLElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return setShown(true);
    const io = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) {
        setShown(true);
        io.disconnect();
      }
    }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const max = Math.max(...rows.map((r) => r.value), 1);

  return (
    <figure ref={ref} className="not-prose my-12 border-2 border-[#090909] bg-[#eceae3] p-5 text-[#090909] shadow-[8px_8px_0_0_#090909] md:p-6">
      <p className="m-0 font-[family-name:var(--font-geist-pixel-square)] text-[1.35rem] leading-none tracking-[-0.04em]">{title}</p>
      <dl className="m-0 mt-6 space-y-4">
        {rows.map((r) => (
          <div key={r.label}>
            <dt className="flex items-baseline justify-between gap-4 font-mono text-[11px] uppercase tracking-[0.12em]">
              <span className={r.highlight ? "" : "text-[#090909]/65"}>{r.label}</span>
            </dt>
            <dd className="m-0 mt-1.5 flex items-center gap-3">
              <span className="relative block h-6 flex-1 bg-[#090909]/[0.07]">
                <span
                  className={`absolute inset-y-0 left-0 border-2 border-[#090909] transition-[width] duration-[900ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${r.highlight ? "bg-[#f4d44d] shadow-[3px_3px_0_0_#090909]" : "bg-[#090909]"}`}
                  style={{ width: shown ? `${(r.value / max) * 100}%` : "0%" }}
                />
              </span>
              <span className="w-20 shrink-0 text-right font-mono text-[13px] tabular-nums">{r.display ?? `${r.value}${unit ?? ""}`}</span>
            </dd>
          </div>
        ))}
      </dl>
      {caption || note ? (
        <figcaption className="mt-5 border-t-2 border-[#090909] pt-4 text-[15px] leading-relaxed text-[#090909]/80">
          {caption}
          {note ? <span className="mt-2 block font-mono text-[10px] uppercase tracking-[0.16em] text-[#090909]/55">{note}</span> : null}
        </figcaption>
      ) : null}
    </figure>
  );
}
