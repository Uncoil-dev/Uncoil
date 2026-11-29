"use client";

import { useRef } from "react";
import { useInView } from "framer-motion";
import { drawFit } from "./fit-art";
import { FIT_ROWS, fitLayout } from "./fit-layout";
import { useCalm } from "./use-calm";
import { useCell, useGridCanvas } from "./use-grid";

/**
 * Three small scenes above the comparison, one per kind of tool, standing on the rule that opens
 * the table. On wide screens each sits over its own column; on phones the three share the width.
 * The scan frame on the Uncoil scene reads back once, when the strip first comes into view.
 */
export function FitScenes() {
  const calm = useCalm();
  const cell = useCell();
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inView = useInView(boxRef, { once: true, amount: 0.6 });
  const startedAt = useRef<number | null>(null);

  useGridCanvas(
    canvasRef,
    ({ px, scale, seconds }) => {
      if (inView && startedAt.current === null) startedAt.current = seconds;
      const t = calm ? 99 : startedAt.current === null ? 0 : seconds - startedAt.current;
      drawFit(px, fitLayout(px.w, scale), t);
    },
    { still: calm },
  );

  return (
    <div ref={boxRef} aria-hidden="true" className="mt-10 overflow-hidden lg:ml-[17%]" style={{ height: FIT_ROWS * cell }}>
      <canvas ref={canvasRef} className="block [image-rendering:pixelated]" />
    </div>
  );
}
