"use client";

import { useRef } from "react";
import { CREAM, INK, YELLOW, type Px } from "@/components/marketing/home/pixels";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas, type Frame } from "@/components/marketing/home/use-grid";

/** Seconds in one loop: the code travels out, the project takes it, the key travels back. */
const LOOP = 7;

/** What is lit at a moment in the loop; `still` shows the finished state with the key mid-way. */
export function linkBeat(seconds: number, still: boolean, picked = true) {
  if (!picked) return { code: null, key: null, project: false, terminal: false };
  if (still) return { code: null, key: 0.5, project: true, terminal: true };
  const t = seconds % LOOP;
  const ease = (p: number) => p * p * (3 - 2 * p);
  return {
    code: t < 2.4 ? ease(t / 2.4) : null,
    key: t >= 3.2 && t < 5.6 ? ease((t - 3.2) / 2.4) : null,
    project: t >= 2.4,
    terminal: t >= 5.6,
  };
}

const KEY = ["YYY.....", "Y.YYYYYY", "YYY..Y.Y"];

function frame(px: Px, x0: number, y0: number, x1: number, y1: number, color: number) {
  px.rect(x0, y0, x1 - x0, y1 - y0, INK);
  px.rect(x0, y0, x1 - x0, 1, color);
  px.rect(x0, y1 - 1, x1 - x0, 1, color);
  px.rect(x0, y0, 1, y1 - y0, color);
  px.rect(x1 - 1, y0, 1, y1 - y0, color);
}

/**
 * The terminal connect page's scene: a terminal showing the code, a dotted link, and the project
 * box. The code travels to the project, then the key travels back to the terminal only. Everything
 * is labelled in HTML under the art; the canvas draws the shapes on the homepage's pixel grid.
 */
export function CliLinkScene({ code, projectName }: { code?: string; projectName?: string }) {
  const still = useCalm();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shownCode = code || "ABCD-1234";
  const picked = Boolean(projectName);

  useGridCanvas(
    canvasRef,
    ({ px, seconds }: Frame) => {
      const { w: W, h: H } = px;
      px.clear(INK);
      const beat = linkBeat(seconds, still, picked);
      const ty0 = Math.round(H * 0.08);
      const ty1 = Math.round(H * 0.62);
      const [tx0, tx1] = [Math.round(W * 0.03), Math.round(W * 0.37)];
      const [px0, px1] = [Math.round(W * 0.63), Math.round(W * 0.97)];

      // The terminal: a window whose title bar turns yellow once the key has arrived.
      frame(px, tx0, ty0, tx1, ty1, beat.terminal ? YELLOW : CREAM);
      px.rect(tx0, ty0, tx1 - tx0, 5, beat.terminal ? YELLOW : CREAM);
      for (let d = 0; d < 3; d++) px.rect(tx0 + 2 + d * 3, ty0 + 2, 1, 1, INK);

      // The project: a box with a few trace bars, lit once it has the code.
      frame(px, px0, ty0, px1, ty1, beat.project ? YELLOW : CREAM);
      const bw = px1 - px0 - 6;
      [[0, 0.7], [0.2, 0.6], [0.45, 0.5]].forEach(([o, l], j) => {
        px.rect(px0 + 3 + Math.round(bw * o), ty0 + Math.round((ty1 - ty0) * 0.5) + j * 4, Math.round(bw * l), 2, j === 1 ? YELLOW : CREAM);
      });

      // The dotted link between them, with the packets on it.
      const ly = Math.round(H * 0.35);
      const [lx0, lx1] = [tx1 + 3, px0 - 3];
      for (let x = lx0; x < lx1; x += 3) px.set(x, ly, CREAM);
      if (beat.code !== null) {
        const x = Math.round(lx0 + (lx1 - lx0 - 6) * beat.code);
        px.rect(x, ly - 1, 6, 3, CREAM);
        px.set(x + 1, ly, INK);
        px.set(x + 3, ly, INK);
      }
      if (beat.key !== null) px.sprite(KEY, Math.round(lx1 - 8 - (lx1 - lx0 - 8) * beat.key), ly - 1, { Y: YELLOW });
    },
    { still, redraw: `${picked}` },
  );

  const label = "font-mono uppercase tracking-[0.12em]";
  return (
    <figure className="m-0 [container-type:inline-size]" aria-label="Your terminal shows a code. Confirm it in the browser to connect it to your project; the key comes back to the terminal only.">
      <div className="relative w-full" style={{ aspectRatio: "2 / 1" }}>
        <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
          <canvas ref={canvasRef} className="block [image-rendering:pixelated]" />
        </div>
        <div className="absolute leading-tight" style={{ left: "6%", top: "22%", width: "28%", fontSize: "max(9px, 3.1cqw)" }}>
          <p className="font-mono text-[#eceae3]/70">$ sdk login<span aria-hidden="true" className="ml-[0.4em] inline-block h-[0.95em] w-[0.5em] translate-y-[0.12em] bg-[#eceae3] motion-safe:animate-[cursor-blink_1.1s_steps(1)_infinite]" /></p>
          <p className="mt-[0.6em] font-mono text-[#eceae3]/70">Code</p>
          <p className="font-mono font-bold tracking-[0.04em] text-[#f4d44d]" style={{ fontSize: "1.12em" }}>{shownCode}</p>
        </div>
        <div className="absolute leading-tight" style={{ left: "66%", top: "20%", width: "29%", fontSize: "max(9px, 3.1cqw)" }}>
          <p className="truncate font-mono text-[#eceae3]">{projectName || "My project"}</p>
        </div>
      </div>
      <figcaption className="grid grid-cols-[1fr_auto_1fr] gap-x-[2%] text-[#eceae3]" style={{ fontSize: "max(10px, 2.4cqw)" }}>
        <div className="text-left">
          <p className={`${label} text-[#eceae3]`}>Your terminal</p>
          <p className={`${label} mt-1 text-[#f4d44d]`}>Code {shownCode}</p>
        </div>
        <div className={`${label} w-[26cqw] text-center text-[#eceae3]/75`}>
          <p>Code →</p>
          <p className="mt-1">← Key</p>
        </div>
        <div className="text-right">
          <p className={`${label} text-[#eceae3]`}>Your project</p>
          <p className={`${label} mt-1 text-[#eceae3]/70`}>Gets the code</p>
        </div>
      </figcaption>
    </figure>
  );
}
