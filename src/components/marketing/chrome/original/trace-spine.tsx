"use client";

import { useState, type ReactNode } from "react";
import { traceReachY } from "./trace-reach";

type Reach = (e: { currentTarget: HTMLElement }) => void;

/**
 * One column of the trace map: a node, a thin line down from it, and a yellow line that runs
 * from the node to whichever step the pointer is on. Give `reach` to each step's hover and focus.
 */
export function TraceSpine({ className = "", children }: { className?: string; children: (reach: Reach) => ReactNode }) {
  const [y, setY] = useState<number | null>(null);
  const on = y !== null;
  return (
    <div data-trace-col className={`relative pl-5 ${className}`} onMouseLeave={() => setY(null)}>
      <span className={`absolute -left-[3.5px] -top-[3.5px] size-2 transition-colors ${on ? "bg-[#f4d44d] shadow-[0_0_12px_#f4d44d]" : "bg-white/60"}`} aria-hidden="true" />
      <span className="absolute bottom-1 left-0 top-0 w-px bg-white/15" aria-hidden="true" />
      <span className="pointer-events-none absolute left-0 top-0 w-px bg-[#f4d44d] shadow-[0_0_8px_#f4d44d] transition-[height,opacity] duration-300 ease-out motion-reduce:transition-none" style={{ height: y ?? 0, opacity: on ? 1 : 0 }} aria-hidden="true" />
      <span className="pointer-events-none absolute -left-[2px] size-[5px] bg-[#f4d44d] transition-[top,opacity] duration-300 ease-out motion-reduce:transition-none" style={{ top: (y ?? 0) - 2.5, opacity: on ? 1 : 0 }} aria-hidden="true" />
      {children((e) => setY(traceReachY(e.currentTarget)))}
    </div>
  );
}

/** The short branch from the column line to a step. Sits inside a `group` link. */
export function Tick({ className = "" }: { className?: string }) {
  return <span data-trace-tick className={`-ml-5 mr-2.5 h-px w-2.5 shrink-0 bg-white/20 transition-all group-hover:w-4 group-hover:bg-[#f4d44d] group-focus-visible:bg-[#f4d44d] ${className}`} aria-hidden="true" />;
}

/**
 * A row of nodes on one horizontal line. The yellow line runs from the left edge to the node in
 * use. Each node sits at the left edge of its column.
 */
export function TraceRow({ count, at, className = "", children }: { count: number; at: number | null; className?: string; children: (i: number) => ReactNode }) {
  return (
    <div className={`relative ${className}`}>
      <span className="pointer-events-none absolute inset-x-0 top-0 h-px bg-white/20" aria-hidden="true" />
      <span className="pointer-events-none absolute left-0 top-0 h-px bg-[#f4d44d] shadow-[0_0_8px_#f4d44d] transition-[width,opacity] duration-500 ease-[cubic-bezier(.16,1,.3,1)] motion-reduce:transition-none" style={{ width: `${((at ?? 0) / count) * 100}%`, opacity: at === null ? 0 : 1 }} aria-hidden="true" />
      <div className="grid" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="relative min-w-0">
            <span className={`absolute -left-[3.5px] -top-[3.5px] size-2 transition-colors ${at !== null && i <= at ? "bg-[#f4d44d]" : "bg-white/60"} ${at === i ? "shadow-[0_0_12px_#f4d44d]" : ""}`} aria-hidden="true" />
            {children(i)}
          </div>
        ))}
      </div>
    </div>
  );
}
