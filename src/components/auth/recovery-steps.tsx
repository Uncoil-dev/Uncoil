"use client";

import { useEffect, useState } from "react";

export type RecoveryStage = "request" | "sent" | "reset" | "expired";

/** Small pixel icons, one per stop. `#` is a lit pixel. */
const ICONS = {
  envelope: ["##########", "##......##", "#.#....#.#", "#..#..#..#", "#...##...#", "#........#", "##########"],
  inbox: ["..######..", ".#......#.", "#........#", "#........#", "####..####", "#..####..#", "##########"],
  key: ["..........", ".###......", "#...#.....", "#...######", "#...#.#.##", ".###......", ".........."],
} as const;

export const RECOVERY_STOPS = [
  { icon: "envelope", title: "Ask for a link", note: "Type your email" },
  { icon: "inbox", title: "Open the email", note: "Link lasts 1 hour" },
  { icon: "key", title: "New password", note: "Then sign in" },
] as const;

/** Which stop the visitor is on. An expired link sends them back to the first stop. */
export function currentStop(stage: RecoveryStage) {
  return stage === "sent" ? 1 : stage === "reset" ? 2 : 0;
}

function PixelIcon({ rows, className }: { rows: readonly string[]; className: string }) {
  return (
    <svg viewBox={`0 0 ${rows[0].length} ${rows.length}`} shapeRendering="crispEdges" aria-hidden="true" className={className}>
      {rows.flatMap((row, y) => [...row].map((cell, x) => (cell === "#" ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="currentColor" /> : null)))}
    </svg>
  );
}

/**
 * The three stops of a password reset, with the visitor's stop lit in yellow. The line between
 * the stops fills once up to the current stop when the page opens, then holds still.
 */
export function RecoverySteps({ stage, tone = "dark" }: { stage: RecoveryStage; tone?: "dark" | "band" }) {
  const current = currentStop(stage);
  const [filled, setFilled] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setFilled(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const band = tone === "band";

  return (
    <ol className="relative grid grid-cols-3" aria-label={`Step ${current + 1} of 3: ${RECOVERY_STOPS[current].title}`}>
      <span aria-hidden="true" className={`absolute left-[16.66%] right-[16.66%] h-0.5 bg-[#eceae3]/20 ${band ? "top-5" : "top-7"}`} />
      <span
        aria-hidden="true"
        className={`absolute left-[16.66%] h-0.5 bg-[#f4d44d] transition-[width] duration-[900ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${band ? "top-5" : "top-7"}`}
        style={{ width: filled ? `${(current / 2) * 66.66}%` : "0%" }}
      />
      {RECOVERY_STOPS.map((stop, i) => {
        const state = i < current ? "done" : i === current ? "current" : "next";
        return (
          <li key={stop.title} data-state={state} aria-current={state === "current" ? "step" : undefined} className="relative flex flex-col items-center text-center">
            <span className={`relative flex items-center justify-center border-2 ${band ? "size-10" : "size-14"} ${state === "current" ? "border-[#f4d44d] bg-[#f4d44d] text-[#090909] shadow-[4px_4px_0_0_#eceae3]" : state === "done" ? "border-[#eceae3] bg-[#090909] text-[#eceae3]" : "border-[#eceae3]/30 bg-[#090909] text-[#eceae3]/35"}`}>
              <PixelIcon rows={ICONS[stop.icon]} className={band ? "w-5" : "w-7"} />
            </span>
            <span className={`mt-3 px-1 font-mono uppercase leading-4 tracking-[0.06em] sm:tracking-[0.12em] ${band ? "text-[10px]" : "text-[11px]"} ${state === "next" ? "text-[#eceae3]/45" : state === "current" ? "text-[#f4d44d]" : "text-[#eceae3]"}`}>{stop.title}</span>
            {band ? null : <span className={`mt-1 text-[13px] leading-5 ${state === "next" ? "text-[#eceae3]/40" : "text-[#eceae3]/70"}`}>{stop.note}</span>}
          </li>
        );
      })}
    </ol>
  );
}
