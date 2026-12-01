"use client";

import { useEffect, useRef, useState } from "react";
import { LEGS, ROBOT_TOP } from "@/components/marketing/home/pixels";

const ROWS = [...ROBOT_TOP, ...LEGS[0]];
const FILL: Record<string, string> = { C: "#eceae3", K: "#090909", Y: "#f4d44d" };

/** The homepage's robot, drawn large. Its eyes follow the pointer, it blinks, and its aerial light flickers. */
export function BigRobot({ cell = 24, className = "" }: { cell?: number; className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const move = (e: PointerEvent) => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const x = Math.sign(Math.round((e.clientX - (r.left + r.width / 2)) / 160));
      const y = Math.sign(Math.round((e.clientY - (r.top + r.height * 0.35)) / 160));
      setLook((was) => (was.x === x && was.y === y ? was : { x, y }));
    };
    const timer = window.setInterval(() => setTick((t) => t + 1), 220);
    window.addEventListener("pointermove", move, { passive: true });
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pointermove", move);
    };
  }, []);

  const blink = tick % 19 === 0;
  const lamp = tick % 5 < 3;
  return (
    <svg ref={ref} viewBox={`0 0 10 ${ROWS.length}`} width={10 * cell} height={ROWS.length * cell} shapeRendering="crispEdges" className={className} role="img" aria-label="The Uncoil robot">
      {ROWS.flatMap((row, y) =>
        [...row].map((c, x) => {
          if (c === ".") return null;
          // The eyes are drawn afterwards so they can move; the aerial light flickers.
          const eye = y === 4 && c === "Y";
          const aerial = y === 0 && c === "Y";
          return <rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={eye ? FILL.K : aerial && !lamp ? "#fff4b5" : FILL[c]} />;
        }),
      )}
      {!blink && [3, 6].map((x) => <rect key={x} x={x + look.x} y={4 + look.y} width={1} height={1} fill={FILL.Y} />)}
      {blink && [3, 6].map((x) => <rect key={x} x={x} y={4} width={1} height={0.34} fill={FILL.Y} />)}
    </svg>
  );
}
