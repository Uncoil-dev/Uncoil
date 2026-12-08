"use client";

import type { CSSProperties } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { CopyPromptButton } from "./copy-prompt";
import { MAIL } from "./founder";
import { BODY, primary, secondary } from "./ui";
import { INK_GRID, InkMarks } from "./paper";
import { FIELD_COLS, FIELD_ROWS, fieldCells } from "./closing-field";

// The closing is one short ask: a two-line headline, one line, two buttons, then a field of square
// cells in the logo's dissolve rising out of a low yellow glow. Nothing to read or click in the art.

const CELL = 64;
const CELLS = fieldCells();
const W = FIELD_COLS * CELL;
const H = FIELD_ROWS * CELL;

function Field() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none relative -mt-10 h-[300px] overflow-hidden md:-mt-14 md:h-[384px]"
      // The field fades out at the bottom too, so it melts into the footer instead of ending on a line.
      style={{ maskImage: "linear-gradient(to bottom, black 45%, transparent 100%)", WebkitMaskImage: "linear-gradient(to bottom, black 45%, transparent 100%)" }}
    >
      {/* The glow the cells rise out of, low and in the middle. */}
      <span className="absolute inset-x-0 bottom-0 h-full" style={{ background: "radial-gradient(ellipse 42% 70% at 50% 75%, rgba(244,212,77,0.22), rgba(244,212,77,0.06) 55%, transparent 80%)" }} />
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        shapeRendering="crispEdges"
        className="absolute bottom-0 left-1/2 -translate-x-1/2"
        style={{ maskImage: "radial-gradient(ellipse 50% 100% at 50% 100%, black 55%, transparent 100%)", WebkitMaskImage: "radial-gradient(ellipse 50% 100% at 50% 100%, black 55%, transparent 100%)" }}
      >
        {Array.from({ length: FIELD_COLS + 1 }, (_, i) => (
          <line key={`v${i}`} x1={i * CELL + 0.5} y1={0} x2={i * CELL + 0.5} y2={H} stroke="rgba(236,234,227,0.07)" />
        ))}
        {Array.from({ length: FIELD_ROWS }, (_, i) => (
          <line key={`h${i}`} x1={0} y1={i * CELL + 0.5} x2={W} y2={i * CELL + 0.5} stroke="rgba(236,234,227,0.07)" />
        ))}
        {CELLS.map((c, i) => (
          <rect
            key={i}
            x={c.x * CELL + 1}
            y={c.y * CELL + 1}
            width={CELL - 1}
            height={CELL - 1}
            fill={c.yellow ? "#f4d44d" : "#eceae3"}
            opacity={c.yellow ? 0.55 : c.a}
            className={c.blink === null ? undefined : "close-blink"}
            style={c.blink === null ? undefined : ({ "--a": c.a, animationDelay: `${c.blink}s` } as CSSProperties)}
          />
        ))}
      </svg>
      <style>{`@keyframes close-blink{0%,100%{opacity:var(--a)}50%{opacity:.02}}@media (prefers-reduced-motion:no-preference){.close-blink{animation:close-blink 6s ease-in-out infinite}}`}</style>
    </div>
  );
}

export function Closing() {
  return (
    <section id="close" data-doc-grid="" style={INK_GRID} className="relative isolate overflow-hidden px-5 pt-16 text-[#eceae3] md:px-10 md:pt-24" aria-labelledby="close-title">
      {/* The light sheets' drafting grid, grain and marks, drawn in cream; the footer below shares them. */}
      <InkMarks marks="close" />
      <div className="relative z-10 mx-auto flex max-w-[1200px] flex-col items-center text-center">
        <h2 id="close-title" className="font-pixel text-[clamp(2.6rem,6.4vw,6.25rem)] leading-[0.88] tracking-[-0.07em] text-balance">
          Ship the agent.
          <span className="block text-[#eceae3]/45">Sleep through the night.</span>
        </h2>
        <p className={`mx-auto mt-7 max-w-[34rem] text-[#eceae3]/75 ${BODY}`}>
          Start free in five minutes. When a run fails, Uncoil shows the step that broke it, what it cost and how to fix it.
        </p>
        <div className="mt-9 grid w-full gap-4 sm:flex sm:w-fit sm:flex-wrap sm:justify-center">
          <Link href={appHref("/sign-up")} className={primary("ink")}>
            Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
          <CopyPromptButton wide label="Copy the setup prompt" className={secondary("ink")} />
        </div>
        {/* While there are no customers yet, the founder sets it up with you: the fastest real start. */}
        <a
          href={`mailto:${MAIL}?subject=${encodeURIComponent("Set up Uncoil with me")}`}
          className="mt-6 text-[15px] text-[#eceae3]/65 underline decoration-[#eceae3]/30 underline-offset-4 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d]"
        >
          Rather have help? Email me and I&apos;ll set it up with you.
        </a>
      </div>
      <Field />
    </section>
  );
}
