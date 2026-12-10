"use client";

import dynamic from "next/dynamic";
import { useRef } from "react";
import { appHref } from "@/lib/app-links";
import { CREAM, pines, type Scene } from "./pixels";
import { groundArt, robotInFront } from "./hero-art";
import { useGridCanvas } from "./use-grid";
import { useCase } from "./case-state";
import { PREDAWN, clearStars, landscapeUnder, toBuffer, useCopyBoxes } from "./sky";
import { BODY, H2 } from "./ui";
import { useCalm } from "./use-calm";
import { riseOf, standingX } from "./handoff";
import { DAWN_ROWS } from "./dawn";

// The real trace view ships in its own chunk, so it never holds up the hero. It is still
// rendered on the server, so the section never shows an empty frame while it loads.
const TraceWindow = dynamic(() => import("./product-view").then((m) => m.TraceWindow));

/**
 * The picked failed run, standing in the pixel world like a signboard on two posts: the trace
 * view opened on the step that explains the failure, under three plain notes that name the
 * step, what went wrong and what it led to. It always tells the failure picked in the hero.
 */
export function Product() {
  const c = useCase();
  const calm = useCalm();
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const copy = useCopyBoxes(sectionRef);

  useGridCanvas(
    canvasRef,
    ({ px, scale, seconds }) => {
      const section = sectionRef.current;
      const board = boardRef.current;
      if (!section || !board) return;
      const sr = section.getBoundingClientRect();
      const br = board.getBoundingClientRect();
      const groundY = Math.round((sr.height - 40) / scale);
      const bx0 = Math.round((br.left - sr.left) / scale);
      const bx1 = Math.round((br.right - sr.left) / scale);
      const bBottom = Math.round((br.bottom - sr.top) / scale);
      const s: Scene = { px, cam: 0, groundY, t: seconds };
      const words = toBuffer(copy.current, scale, 4);
      // Before dawn: fewer stars, and first light along the horizon where the sun will come up.
      landscapeUnder(s, 1.5, 0.5, words, PREDAWN);
      // A star is never left in the band a line of text runs along, even beside it.
      clearStars(px, toBuffer(copy.current, scale, 8).map((b) => ({ ...b, x: 0, w: px.w })));
      const postL = bx0 + Math.round((bx1 - bx0) * 0.12);
      const postR = bx1 - Math.round((bx1 - bx0) * 0.12);
      pines(s, [[postL - 40, postL + 20], [postR - 20, postR + 20]], 1);
      groundArt(s, []);
      // Two posts carry the board down to the ground, with a crossbeam just under it.
      for (const x of [postL, postR]) {
        px.rect(x - 1, bBottom, 3, groundY - bBottom, CREAM);
        px.rect(x - 3, groundY - 3, 7, 3, CREAM);
      }
      px.rect(postL, bBottom + 4, postR - postL, 1, CREAM);
      // The robot stands under the board; as the dawn strip scrolls in it walks off to the right,
      // so the carrier on the strip is the only robot in view. With reduced motion the carrier
      // stands on the strip, so this one is not drawn.
      if (!calm) {
        const rise = riseOf(sr.bottom, DAWN_ROWS * scale, window.innerHeight);
        const x = standingX(postL + 18, px.w, rise);
        robotInFront(px, x, groundY - 3, x === postL + 18 ? Math.floor(seconds * 1.2) % 2 : Math.floor(x / 2) % 4);
      }
    },
    { still: calm, redraw: c.id },
  );

  return (
    <section ref={sectionRef} id="trace" className="relative isolate scroll-mt-16 overflow-hidden bg-[#090909] px-5 pb-[calc(58px+22*var(--c))] pt-8 text-[#eceae3] [--c:4px] min-[640px]:[--c:5px] min-[1100px]:[--c:6px] md:px-10 md:pt-10" aria-labelledby="mix-trace-title">
      {/* Older links to the logs chapter land here. */}
      <span id="logs" aria-hidden="true" className="absolute top-0 scroll-mt-16" />
      <div className="absolute inset-0 -z-10" aria-hidden="true">
        <canvas ref={canvasRef} className="block [image-rendering:pixelated]" />
      </div>
      <div className="mx-auto w-full max-w-[1280px]">
        <div className="grid items-end gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <h2 id="mix-trace-title" className={H2}>
            <span data-clear className="inline-block max-w-[14ch]">See which step broke, and why.</span>
          </h2>
          <div data-clear className="lg:pb-2">
            <p className={`max-w-[40ch] text-[#eceae3]/85 ${BODY}`}>When an agent run fails, Uncoil opens it on the step that broke, with the error and the input that caused it.</p>
            <a
              href={appHref("/demo/project")}
              className="mt-6 inline-flex min-h-12 items-center gap-2 bg-[#f4d44d] px-6 text-[15px] text-[#090909] shadow-[5px_5px_0_0_#eceae3] transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3]"
            >
              Open the demo <span aria-hidden="true">→</span>
            </a>
          </div>
        </div>

        <ol data-clear className="mt-10 grid gap-x-10 gap-y-5 md:grid-cols-3">
          {[
            ["The step", `Step ${String(c.cause).padStart(2, "0")}, ${c.steps[c.cause - 1].name}.`],
            ["What went wrong", c.causeShort],
            ["What it led to", c.failShort],
          ].map(([title, text]) => (
            <li key={title} className="border-t-2 border-[#eceae3]/30 pt-4">
              <p className="text-lg font-medium">{title}</p>
              <p className="mt-0.5 text-[#eceae3]/70">{text}</p>
            </li>
          ))}
        </ol>

        <div ref={boardRef} data-board data-clear className="mt-10 min-w-0 shadow-[10px_10px_0_0_#f4d44d]">
          <TraceWindow key={c.id} c={c} />
          <p className={`border-2 border-t-0 border-[#eceae3] bg-[#090909] px-4 py-3 text-[#eceae3]/85 ${BODY}`}>{c.shows}</p>
        </div>
      </div>
    </section>
  );
}
