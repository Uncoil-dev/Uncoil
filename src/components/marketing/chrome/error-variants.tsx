"use client";

import type { ReactNode } from "react";
import { PixelField } from "./pixel-field";

const mono = "font-mono uppercase tracking-[0.14em]";
export type ErrorProps = { code: "404" | "500"; reason: string; title: string; body: string; actions: ReactNode; detail?: ReactNode };
const SOURCES = { "404": { text: "404" }, "500": { text: "500" } } as const;
const page = "relative min-h-svh overflow-hidden bg-[#090909] text-[#eceae3]";

/** Error 2, Waterfall: the request as five spans; the failed one is cut off and hatched, with a blinking cursor where it stopped. */
export function ErrorWaterfall({ code, reason, title, body, actions, detail }: ErrorProps) {
  const failed = code === "404" ? 1 : 3;
  const spans = [
    ["request", 0, 100],
    ["route", 3, 14],
    ["load data", 17, 30],
    ["render", 47, 34],
    ["respond", 81, 16],
  ] as const;
  return (
    <main className={page}>
      <div className="mx-auto grid min-h-svh max-w-[1440px] content-center gap-14 px-5 pb-16 pt-28 md:px-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-center">
        <div>
          <p className={`${mono} text-[11px] text-[#f4d44d]`}>Error {code} · {reason}</p>
          <div className="mt-6 w-[min(100%,360px)]">
            <PixelField source={SOURCES[code]} cols={70} label={`Error ${code}`} />
          </div>
          <h1 className="mt-8 font-pixel text-[clamp(2rem,4vw,3.5rem)] leading-[0.95] tracking-[-0.05em]">{title}</h1>
          <p className="mt-4 max-w-md leading-7 text-[#eceae3]/65">{body}</p>
          {detail && <div className="mt-3">{detail}</div>}
          <div className="mt-8 flex flex-wrap gap-3">{actions}</div>
        </div>
        <div className="border border-[#eceae3]/15" aria-hidden="true">
          <p className={`${mono} flex justify-between border-b border-[#eceae3]/15 px-5 py-3 text-[10px] text-[#eceae3]/45`}>
            <span>trace · req_7f3a91</span>
            <span>{code === "404" ? "38" : "412"} ms</span>
          </p>
          <div className="grid gap-4 px-5 py-7">
            {spans.map(([name, left, width], i) => {
              const cut = i === failed;
              const after = i > failed;
              return (
                <div key={name} className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-4">
                  <span className={`${mono} text-[10px] ${cut ? "text-[#f4d44d]" : after ? "text-[#eceae3]/25" : "text-[#eceae3]/60"}`}>{name}</span>
                  <span className="relative h-4">
                    {after ? (
                      <span className="absolute top-1/2 border-t border-dashed border-[#eceae3]/20" style={{ left: `${left}%`, width: `${width}%` }} />
                    ) : (
                      <span
                        className="absolute top-0 h-4 [animation:chromeRun_1s_cubic-bezier(.16,1,.3,1)_both]"
                        style={{
                          left: `${left}%`,
                          width: `${cut ? width * 0.45 : width}%`,
                          animationDelay: `${i * 0.18}s`,
                          background: cut ? "repeating-linear-gradient(135deg,#f4d44d 0 3px,transparent 3px 6px)" : i === 0 ? "rgb(236 234 227 / .25)" : "rgb(236 234 227 / .7)",
                        }}
                      />
                    )}
                    {cut && <span className="absolute top-0 h-4 w-[3px] animate-pulse bg-[#f4d44d]" style={{ left: `calc(${left + width * 0.45}% + 3px)` }} />}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="border-t border-[#eceae3]/15 px-5 py-4 font-mono text-[12px] text-[#eceae3]/60">
            <span className="text-[#f4d44d]">✕ {spans[failed][0]}</span> · {code === "404" ? "no page matches this address" : "the server stopped before it could answer"}
          </p>
        </div>
      </div>
    </main>
  );
}

/** Error 3, Sand: the code fills the width and slowly erodes into falling pixels, with the message centred under it. */
export function ErrorSand({ code, reason, title, body, actions, detail }: ErrorProps) {
  return (
    <main className={page}>
      <div className="mx-auto flex min-h-svh max-w-[1440px] flex-col items-center justify-center px-5 pb-16 pt-28 text-center md:px-10">
        <p className={`${mono} text-[11px] text-[#f4d44d]`}>Error {code} · {reason}</p>
        <div className="mt-8 w-full max-w-[1100px]">
          <PixelField source={SOURCES[code]} cols={120} crumble crumbleFrom={0.45} label={`Error ${code}`} />
        </div>
        <h1 className="mt-6 font-pixel text-[clamp(2rem,4vw,3.5rem)] leading-[0.95] tracking-[-0.05em]">{title}</h1>
        <p className="mt-4 max-w-lg leading-7 text-[#eceae3]/65">{body}</p>
        {detail && <div className="mt-3">{detail}</div>}
        <div className="mt-8 flex flex-wrap justify-center gap-3">{actions}</div>
      </div>
    </main>
  );
}

/** Error 4, Your own trace: the error shown the way Uncoil shows a failed run, with the failed step open. */
export function ErrorTraceView({ code, reason, title, body, actions, detail }: ErrorProps) {
  const steps = code === "404" ? [["GET request", "2 ms", "ok"], ["match route", "4 ms", "fail"], ["load page", "—", "skip"], ["render", "—", "skip"]] : [["GET request", "2 ms", "ok"], ["match route", "4 ms", "ok"], ["load data", "188 ms", "ok"], ["render page", "218 ms", "fail"], ["respond", "—", "skip"]];
  return (
    <main className={page}>
      <div className="mx-auto grid min-h-svh max-w-[1440px] content-center gap-12 px-5 pb-16 pt-28 md:px-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-center">
        <div>
          <p className="font-pixel text-[clamp(5rem,11vw,10rem)] leading-[0.8] tracking-[-0.07em] text-[#f4d44d]">{code}</p>
          <h1 className="mt-8 font-pixel text-[clamp(2rem,3.6vw,3.25rem)] leading-[0.95] tracking-[-0.05em]">{title}</h1>
          <p className="mt-4 max-w-md leading-7 text-[#eceae3]/65">{body}</p>
          {detail && <div className="mt-3">{detail}</div>}
          <div className="mt-8 flex flex-wrap gap-3">{actions}</div>
        </div>
        <div className="border border-[#eceae3]/20 bg-[#0e0e0d] font-mono text-[12.5px]" aria-hidden="true">
          <div className="flex items-center justify-between border-b border-[#eceae3]/15 px-4 py-3">
            <span className="flex items-center gap-3">
              <span className="bg-[#f4d44d] px-1.5 py-0.5 text-[10px] text-[#090909]">{code}</span>
              <span className="text-[#eceae3]/80">req_7f3a91</span>
            </span>
            <span className={`${mono} text-[10px] text-[#eceae3]/40`}>{reason} · eu-north</span>
          </div>
          {steps.map(([name, ms, state], i) => (
            <div key={name}>
              <div className={`grid grid-cols-[24px_minmax(0,1fr)_70px] items-center px-4 py-2.5 ${state === "fail" ? "bg-[#f4d44d]/[0.08]" : ""} ${state === "skip" ? "text-[#eceae3]/25" : ""}`}>
                <span className={state === "fail" ? "text-[#f4d44d]" : state === "ok" ? "text-[#eceae3]/50" : ""}>{state === "fail" ? "✕" : state === "ok" ? "✓" : "·"}</span>
                <span style={{ paddingLeft: i * 14 }}>{name}</span>
                <span className="text-right text-[#eceae3]/45">{ms}</span>
              </div>
              {state === "fail" && (
                <div className="border-y border-[#f4d44d]/30 px-4 py-4 pl-10 text-[#eceae3]/70">
                  <p className="text-[#f4d44d]">{code === "404" ? "NotFound: no page at this address" : "Error: render failed before the response was sent"}</p>
                  <p className="mt-2 text-[#eceae3]/45">{code === "404" ? "The link may be old, or the page moved." : "Logged automatically. No action needed from you."}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}

/** Error 5, Scan: the code in striped pixel type, the Dissolve logo's bars, with one yellow scan line passing over it. */
export function ErrorScan({ code, reason, title, body, actions, detail }: ErrorProps) {
  return (
    <main className={page}>
      <div className="mx-auto flex min-h-svh max-w-[1440px] flex-col justify-center px-5 pb-16 pt-28 md:px-10">
        <p className={`${mono} text-[11px] text-[#f4d44d]`}>Error {code} · {reason}</p>
        <div className="relative mt-4 w-fit" aria-hidden="true">
          <p className="bg-[repeating-linear-gradient(to_bottom,#eceae3_0_10px,transparent_10px_16px)] bg-clip-text font-pixel text-[clamp(9rem,26vw,24rem)] leading-[0.85] tracking-[-0.07em] text-transparent">{code}</p>
          <span className="absolute inset-x-[-4%] top-0 h-[3px] bg-[#f4d44d] shadow-[0_0_0_1px_#090909] [animation:chromeScan_3.2s_ease-in-out_infinite_alternate]" />
        </div>
        <div className="mt-8 grid max-w-[1100px] gap-8 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
          <div>
            <h1 className="font-pixel text-[clamp(2rem,4vw,3.5rem)] leading-[0.95] tracking-[-0.05em]">{title}</h1>
            <p className="mt-4 max-w-md leading-7 text-[#eceae3]/65">{body}</p>
            {detail && <div className="mt-3">{detail}</div>}
          </div>
          <div className="flex flex-wrap gap-3">{actions}</div>
        </div>
      </div>
    </main>
  );
}
