"use client";

import type { ReactNode } from "react";

const mono = "font-mono uppercase tracking-[0.14em]";
export const pad = (n: number) => String(n).padStart(2, "0");

/** A filled yellow step, a hollow step not reached yet, or the pixel cross the error page uses for the step that broke. */
export function StepMark({ state }: { state: "done" | "next" | "broken" }) {
  if (state === "broken")
    return (
      <svg viewBox="0 0 7 7" width={21} height={21} shapeRendering="crispEdges" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5, 6].map((k) => (
          <g key={k}>
            <rect x={k} y={k} width="1" height="1" fill="#f4d44d" />
            <rect x={6 - k} y={k} width="1" height="1" fill="#f4d44d" />
          </g>
        ))}
      </svg>
    );
  return <span className={`block size-[9px] transition-colors duration-300 ${state === "done" ? "bg-[#f4d44d]" : "border border-[#eceae3]/35 bg-[#090909]"}`} aria-hidden="true" />;
}

/**
 * The run line from the error page, used as navigation: the steps sit evenly on a dashed line,
 * and the solid yellow line runs from the first step to the one in use. `items` render under
 * their step, so each step can carry a title or a group of links.
 */
export function StepLine({ count, at, items, onAt, className = "" }: { count: number; at: number; items: (i: number) => ReactNode; onAt: (i: number) => void; className?: string }) {
  const pos = (i: number) => (count === 1 ? 0 : (i / (count - 1)) * 100);
  return (
    <div className={`relative ${className}`}>
      <span className="absolute left-0 right-0 top-[10px] border-t border-dashed border-[#eceae3]/20" aria-hidden="true" />
      <span className="absolute left-0 top-[10px] h-[2px] -translate-y-[0.5px] bg-[#f4d44d] transition-[width] duration-500 ease-[cubic-bezier(.16,1,.3,1)] motion-reduce:transition-none" style={{ width: `${pos(at)}%` }} aria-hidden="true" />
      <div className="relative grid" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} onMouseEnter={() => onAt(i)} onFocus={() => onAt(i)} className="min-w-0">
            <span className="flex h-[21px] items-center">
              <StepMark state={i <= at ? "done" : "next"} />
            </span>
            <span className={`${mono} mt-3 block text-[10px] ${i === at ? "text-[#f4d44d]" : "text-[#eceae3]/45"}`}>{pad(i + 1)}</span>
            {items(i)}
          </div>
        ))}
      </div>
    </div>
  );
}
