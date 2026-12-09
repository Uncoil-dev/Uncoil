"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { Corners } from "@/components/marketing/home/rounds/broke-simple";
import { BODY, H2, LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { CODE_TABS, changedLines } from "./switch-data";

const CELL = 12;
const RUN_MS = 1100;
const ring =
  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d]";

/** A fixed shuffle of the cells, so the dissolve looks the same on every visit. */
function order(n: number, seed: number) {
  let x = seed;
  const r = () => (x = (x * 16807) % 2147483647) / 2147483647;
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Square pixels that fill over the old code, call `onSwap` to put the new code in while it is
 * hidden, then clear away, like the logo's bars. A few of them are yellow. Returns a stop function.
 */
function dissolve(c: HTMLCanvasElement, seed: number, onSwap: () => void) {
  const ctx = c.getContext("2d");
  if (!ctx) {
    onSwap();
    return () => {};
  }
  const host = c.parentElement!;
  const dpr = window.devicePixelRatio || 1;
  const w = host.clientWidth,
    h = host.clientHeight;
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cols = Math.ceil(w / CELL),
    rows = Math.ceil(h / CELL);
  const seq = order(cols * rows, 7 + seed);
  let raf = 0,
    swapped = false;
  const start = performance.now();
  const frame = (now: number) => {
    const t = Math.min(1, (now - start) / RUN_MS);
    // First half: pixels pile on; second half: they fall away in the same order.
    const shown = t < 0.5 ? t * 2 : 2 - t * 2;
    const from = t < 0.5 ? 0 : Math.floor((1 - shown) * seq.length);
    const to = t < 0.5 ? Math.floor(shown * seq.length) : seq.length;
    if (t >= 0.5 && !swapped) {
      swapped = true;
      onSwap();
    }
    ctx.clearRect(0, 0, w, h);
    for (let k = from; k < to; k++) {
      const i = seq[k];
      ctx.fillStyle = i % 29 === 0 ? "#f4d44d" : "#121211";
      ctx.fillRect((i % cols) * CELL, Math.floor(i / cols) * CELL, CELL, CELL);
    }
    if (t < 1) raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => {
    cancelAnimationFrame(raf);
    ctx.clearRect(0, 0, w, h);
    if (!swapped) onSwap();
  };
}

/**
 * How much code changes. One code window with a tab for each way agents are traced today; when it
 * scrolls into view the old setup dissolves into the Uncoil one, once. Before and After switch
 * back and forth on click.
 */
export function SwitchCode() {
  const calm = useCalm();
  const [tab, setTab] = useState(0);
  const [after, setAfter] = useState(false);
  const [seen, setSeen] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stop = useRef<() => void>(() => {});
  const runs = useRef(0);
  useEffect(() => () => stop.current(), []);
  const t = CODE_TABS[tab];

  /** Show the before or after code, through the dissolve unless motion is reduced. */
  const play = (next: boolean, nextTab = tab) => {
    stop.current();
    const swap = () => {
      setTab(nextTab);
      setAfter(next);
    };
    if (calm || !canvas.current) return swap();
    runs.current += 1;
    stop.current = dissolve(canvas.current, runs.current, swap);
  };

  const lines = (after ? t.after : t.before).split("\n");
  // Every version is laid out in one cell, so the window keeps the height of the longest.
  const tallest = Math.max(
    ...CODE_TABS.flatMap((c) => [c.before, c.after]).map(
      (s) => s.split("\n").length,
    ),
  );

  return (
    <section
      id="code"
      className={`relative scroll-mt-16 text-[#090909] ${SECTION}`}
      aria-labelledby="sw-code"
    >
      <div
        className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,7.5fr)_minmax(0,4.5fr)] lg:items-center lg:gap-14`}
      >
        <div className="order-2 min-w-0 lg:order-1">
          <div className="relative border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[10px_10px_0_0_#090909]">
            <div className="flex flex-wrap items-stretch justify-between border-b-2 border-[#eceae3]/15">
              <div
                role="tablist"
                aria-label="How your agent is traced today"
                className="flex"
              >
                {CODE_TABS.map((c, i) => (
                  <button
                    key={c.id}
                    type="button"
                    role="tab"
                    aria-selected={i === tab}
                    aria-controls="sw-code-panel"
                    onClick={() =>
                      i !== tab &&
                      (seen ? play(true, i) : (setTab(i), setAfter(true)))
                    }
                    className={`relative min-h-11 px-3 transition-colors sm:px-4 ${LABEL} ${i === tab ? "text-[#eceae3]" : "text-[#eceae3]/50 hover:text-[#eceae3]"} ${ring}`}
                  >
                    {c.label}
                    {i === tab && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-3 -bottom-[2px] h-[2px] bg-[#f4d44d]"
                      />
                    )}
                  </button>
                ))}
              </div>
              <div
                className="flex border-l-2 border-[#eceae3]/15"
                role="group"
                aria-label="Show code"
              >
                {(["Before", "After"] as const).map((name) => {
                  const on = (name === "After") === after;
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        (name === "After") !== after && play(name === "After")
                      }
                      className={`min-h-11 px-3 sm:px-4 ${LABEL} ${on ? "bg-[#eceae3] text-[#090909]" : "text-[#eceae3]/60 hover:text-[#eceae3]"} ${ring}`}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
            </div>
            <div
              id="sw-code-panel"
              role="tabpanel"
              className="relative overflow-hidden px-5 pb-8 pt-6 md:px-8 md:pb-12 md:pt-8"
            >
              <Corners />
              <p className={`text-[#eceae3]/50 ${LABEL}`}>
                {t.file} · {after ? "Uncoil" : t.from}
              </p>
              <pre
                className="mt-5 overflow-x-auto whitespace-pre-wrap break-all font-mono text-[12px] leading-7 sm:whitespace-pre sm:break-normal md:text-[15px] md:leading-9"
                style={{ minHeight: `${tallest * 2.25}rem` }}
                aria-live="polite"
              >
                <code>
                  {lines.map((l, i) => (
                    <span
                      key={`${after}-${i}`}
                      className={`block ${after && l && !t.before.split("\n").includes(l) && !/^\s*(\/\/|#)/.test(l) ? "text-[#eceae3]" : "text-[#eceae3]/55"}`}
                    >
                      {l || " "}
                    </span>
                  ))}
                </code>
              </pre>
              <canvas
                ref={canvas}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 size-full"
              />
            </div>
          </div>
        </div>
        <motion.div
          className="order-1 lg:order-2"
          viewport={{ once: true, amount: 0.6 }}
          onViewportEnter={() => {
            if (seen) return;
            setSeen(true);
            if (!after) play(true);
          }}
        >
          <h2 id="sw-code" className={H2}>
            A few lines change.
          </h2>
          <p
            className={`mt-6 max-w-[36ch] text-black/75 lg:min-h-[8rem] ${BODY}`}
          >
            {changedLines(t)} lines in {t.file}. {t.note}
          </p>
          <Link
            href="/docs/quickstart"
            className={`mt-6 inline-flex min-h-11 items-center gap-2 underline decoration-black/30 underline-offset-4 hover:decoration-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}
          >
            Read the quickstart{" "}
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </motion.div>
      </div>
    </section>
  );
}
