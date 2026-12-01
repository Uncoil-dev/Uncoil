"use client";

import type { ReactNode } from "react";
import { PixelField } from "./pixel-field";

const mono = "font-mono uppercase tracking-[0.14em]";
const SOURCES = { "404": { text: "404" }, "500": { text: "500" } } as const;
const STEPS = ["request", "route", "load", "render", "respond"];

/**
 * Full-page error. The code is drawn in loose pixels whose right edge keeps crumbling away, and
 * the run under it stops at the step that failed, the way a broken run looks in the trace view.
 */
export function ErrorScene({
  code,
  failedAt,
  reason,
  title,
  body,
  actions,
  detail,
  tone = "night",
}: {
  code: "404" | "500";
  failedAt: number;
  reason: string;
  title: string;
  body: string;
  actions: ReactNode;
  detail?: ReactNode;
  tone?: "night" | "morning";
}) {
  const night = tone === "night";
  const ink = night ? "#eceae3" : "#090909";
  const at = (failedAt / (STEPS.length - 1)) * 100;
  return (
    <main className={`relative min-h-svh overflow-hidden ${night ? "bg-[#090909] text-[#eceae3]" : "bg-[#eceae3] text-[#090909]"}`}>
      <div className="mx-auto flex min-h-svh max-w-[1440px] flex-col justify-start px-5 md:justify-center pb-14 pt-24 md:px-10">
        <p className={`${mono} flex items-center gap-3 text-[11px]`} style={{ color: night ? "#f4d44d" : ink }}>
          <span className="size-2 bg-[#f4d44d]" style={{ outline: night ? "none" : "1px solid #090909" }} aria-hidden="true" />
          Error {code} · {reason}
        </p>

        <div className="mt-6 w-[min(100%,700px)]">
          <PixelField source={SOURCES[code]} cols={150} tone={night ? "cream" : "ink"} crumble label={`Error ${code}`} />
        </div>

        {/* The run: every step up to the failed one is lit, the rest never happened. */}
        <div className="relative mt-8 h-14 w-full max-w-[980px]" aria-hidden="true">
          <span className="absolute left-0 right-0 top-3 border-t border-dashed" style={{ borderColor: night ? "rgb(236 234 227 / .2)" : "rgb(9 9 9 / .2)" }} />
          <span className="absolute left-0 top-3 h-[2px] -translate-y-[0.5px] [animation:chromeRun_1.6s_cubic-bezier(.16,1,.3,1)_both]" style={{ width: `${at}%`, background: night ? "#f4d44d" : "#090909" }} />
          {STEPS.map((s, i) => {
            const done = i < failedAt;
            const failed = i === failedAt;
            const left = (i / (STEPS.length - 1)) * 100;
            return (
              <span key={s} className={`absolute top-0 flex flex-col gap-3 ${i === 0 ? "items-start" : i === STEPS.length - 1 ? "-translate-x-full items-end" : "-translate-x-1/2 items-center"}`} style={{ left: `${left}%` }}>
                {failed ? (
                  <svg viewBox="0 0 7 7" width={21} height={21} shapeRendering="crispEdges" className="mt-[2px]">
                    {[0, 1, 2, 3, 4, 5, 6].map((k) => (
                      <g key={k}>
                        <rect x={k} y={k} width="1" height="1" fill={night ? "#f4d44d" : "#090909"} />
                        <rect x={6 - k} y={k} width="1" height="1" fill={night ? "#f4d44d" : "#090909"} />
                      </g>
                    ))}
                  </svg>
                ) : (
                  <span className="mt-[9px] size-[9px]" style={{ background: done ? "#f4d44d" : "transparent", outline: done && !night ? "1px solid #090909" : "none", border: done ? "none" : `1px solid ${night ? "rgb(236 234 227 / .35)" : "rgb(9 9 9 / .35)"}` }} />
                )}
                <span className={`${mono} hidden whitespace-nowrap text-[10px] sm:block`} style={{ opacity: failed ? 1 : 0.5, color: failed && night ? "#f4d44d" : ink }}>
                  {String(i + 1).padStart(2, "0")} {s}
                </span>
              </span>
            );
          })}
        </div>

        <div className="mt-6 grid max-w-[980px] gap-8 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
          <div>
            <h1 className="font-pixel text-[clamp(2rem,4.4vw,3.75rem)] leading-[0.95] tracking-[-0.05em]">{title}</h1>
            <p className="mt-4 max-w-[520px] text-base leading-7" style={{ opacity: 0.7 }}>{body}</p>
            {detail && <div className="mt-4">{detail}</div>}
          </div>
          <div className="flex flex-wrap gap-3">{actions}</div>
        </div>
      </div>
    </main>
  );
}

export const errorButton =
  "group inline-flex h-12 items-center gap-3 bg-[#f4d44d] px-6 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909] hover:bg-[#fff4b5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current";
export const errorGhost =
  "inline-flex h-12 items-center border border-current/30 px-6 font-mono text-[11px] uppercase tracking-[0.14em] hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current";
