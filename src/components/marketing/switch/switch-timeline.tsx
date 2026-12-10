"use client";

import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { LABEL } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { MOVES, WEEK } from "./switch-data";

const DAYS = Array.from({ length: WEEK + 1 }, (_, d) => d);
/** How long the week takes to play, once, when it scrolls into view. */
const PLAY_MS = 2400;

/** A pixel switch: on (yellow knob right) or off (knob left, hollow). */
function Toggle({ on }: { on: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 14 8"
      className="h-4 w-7 shrink-0"
      shapeRendering="crispEdges"
    >
      <path
        d="M1 0h12v1H1z M0 1h1v6H0z M13 1h1v6h-1z M1 7h12v1H1z"
        fill="currentColor"
      />
      {on ? (
        <rect x="8" y="2" width="4" height="4" fill="#f4d44d" />
      ) : (
        <rect
          x="2"
          y="2"
          width="4"
          height="4"
          fill="currentColor"
          opacity="0.5"
        />
      )}
    </svg>
  );
}

/**
 * The week of running both, on a dark band. A day ruler, two lanes (the old tool, Uncoil) that
 * fill day by day once the band scrolls into view, and the four moves under them, each lighting
 * up as the week reaches its day. It plays once and holds on day 7, with the old tool switched off.
 */
export function SwitchTimeline() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.4 });
  const [day, setDay] = useState(0);

  useEffect(() => {
    if (!inView || calm) return;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / PLAY_MS);
      setDay(t * WEEK);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, calm]);

  const now = calm ? WEEK : day;
  const done = now >= WEEK;
  const pct = (d: number) => `${(d / WEEK) * 100}%`;

  return (
    <section
      id="week"
      className="relative scroll-mt-16 bg-[#090909] px-5 py-12 text-[#eceae3] md:px-10 md:py-16"
      aria-labelledby="sw-week"
    >
      <DarkField />
      <div ref={ref} className="relative mx-auto w-full max-w-[1280px]">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
          <h2
            id="sw-week"
            className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.07em] text-balance"
          >
            One week, both tools on.
            <span className="mt-1 block text-[#eceae3]/40">
              Then the old one goes.
            </span>
          </h2>
          <p className="max-w-[40ch] text-lg leading-8 text-[#eceae3]/80 lg:pb-2">
            Setup takes an afternoon. The week is how long you watch the two
            side by side on the same traffic before you trust the new one.
          </p>
        </div>

        {/* The week: a ruler of days, then one lane per tool. */}
        <div
          className="mt-10 grid grid-cols-[88px_minmax(0,1fr)] gap-x-4 gap-y-3 sm:grid-cols-[150px_minmax(0,1fr)]"
          aria-hidden="true"
        >
          <span />
          <div className="relative h-6">
            {DAYS.map((d) => (
              <span
                key={d}
                className={`absolute top-0 -translate-x-1/2 font-mono text-[11px] tabular-nums transition-colors duration-300 first:translate-x-0 last:-translate-x-full ${d <= now ? "text-[#eceae3]" : "text-[#eceae3]/35"} ${d % 2 && d !== WEEK ? "max-sm:hidden" : ""}`}
                style={{ left: pct(d) }}
              >
                {d === 0 ? "Day 0" : d}
              </span>
            ))}
          </div>

          <p className={`flex items-center gap-2 self-center ${LABEL}`}>
            <Toggle on={!done} />
            Old tool
          </p>
          <div className="relative h-12 border-2 border-[#eceae3]/25">
            <div
              className="absolute inset-y-0 left-0 flex items-center overflow-hidden bg-[#eceae3]/15 px-3"
              style={{ width: pct(now) }}
            >
              <span className={`whitespace-nowrap text-[#eceae3]/75 ${LABEL}`}>
                Still tracing
              </span>
            </div>
            {done && (
              <span
                className={`absolute right-2 top-1/2 -translate-y-1/2 bg-[#090909] px-2 text-[#eceae3] ${LABEL}`}
              >
                Off
              </span>
            )}
          </div>

          <p className={`flex items-center gap-2 self-center ${LABEL}`}>
            <Toggle on />
            Uncoil
          </p>
          <div className="relative h-12 border-2 border-[#f4d44d]">
            <div
              className="absolute inset-y-0 left-0 flex items-center overflow-hidden bg-[#f4d44d] px-3 text-[#090909]"
              style={{ width: pct(now) }}
            >
              <span className={`whitespace-nowrap ${LABEL}`}>
                Tracing from minute one
              </span>
            </div>
          </div>
        </div>

        {/* The four moves, each lit once the week reaches its day. */}
        <ol className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-10">
          {MOVES.map((m, i) => {
            const lit =
              calm || (inView && now >= m.day + (m.day === 0 ? i * 0.35 : 0));
            const last = i === MOVES.length - 1;
            return (
              <li key={m.title} className="relative">
                <div
                  className={`flex h-full flex-col border-2 p-4 transition-colors duration-500 motion-reduce:transition-none md:min-h-44 md:p-5 ${lit ? (last ? "border-[#eceae3] bg-[#eceae3] text-[#090909]" : "border-[#eceae3]/80") : "border-[#eceae3]/20 text-[#eceae3]/45"}`}
                >
                  <p className="flex items-start justify-between gap-3">
                    <span className="font-pixel text-[clamp(1.4rem,1.9vw,1.8rem)] leading-[0.95] tracking-[-0.05em]">
                      {m.title}
                    </span>
                    <span
                      className={`mt-1 shrink-0 font-mono text-[11px] uppercase tracking-[0.14em] ${lit ? (last ? "text-black/60" : "text-[#f4d44d]") : ""}`}
                    >
                      Day {m.day}
                    </span>
                  </p>
                  <p
                    className={`mt-auto pt-4 text-[15px] leading-6 ${lit ? (last ? "text-black/75" : "text-[#eceae3]/75") : ""}`}
                  >
                    {m.body}
                  </p>
                </div>
                {!last && (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 40 12"
                    className="absolute -right-10 top-1/2 hidden w-10 -translate-y-1/2 lg:block"
                  >
                    <path
                      d="M2 6 H34 M28 1 L35 6 L28 11"
                      fill="none"
                      stroke="#eceae3"
                      strokeOpacity={lit ? 0.7 : 0.25}
                      strokeWidth="1.5"
                    />
                  </svg>
                )}
              </li>
            );
          })}
        </ol>
        <p className="sr-only">
          Day 0: make a project and add Uncoil while the old tool keeps tracing.
          Day 1: check a run. Day 7: turn the old tool off.
        </p>
      </div>
    </section>
  );
}
