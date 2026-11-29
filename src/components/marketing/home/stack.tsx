"use client";

import Link from "next/link";
import { useRef, useState, type KeyboardEvent } from "react";
import { ArrowRight, Check, Copy } from "lucide-react";
import { ManualCopy, useCopy } from "./copy-prompt";
import { Eyebrow } from "./eyebrow";
import { MORE_GUIDES, STACKS } from "./stacks";
import { drawStack } from "./stack-art";
import { STACK_ROWS, stackLayout } from "./stack-layout";
import { AFTER_EYEBROW, BODY, H2, LABEL, SECTION, WRAP } from "./ui";
import { useCalm } from "./use-calm";
import { useCell, useGridCanvas } from "./use-grid";

const LINK = `inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`;

/**
 * Six plates, one per stack, on one cable into a numbered board. The selected stack's plate is
 * yellow, and a pulse runs down the cable into the board each time the tab changes; with reduced
 * motion the strip only redraws.
 */
function StackStrip({ sel }: { sel: number }) {
  const calm = useCalm();
  const cell = useCell();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const changed = useRef<{ sel: number; at: number } | null>(null);
  useGridCanvas(
    canvasRef,
    ({ px, seconds }) => {
      if (!changed.current) changed.current = { sel, at: -99 };
      else if (changed.current.sel !== sel) changed.current = { sel, at: seconds };
      drawStack(px, stackLayout(px.w), sel, calm ? -1 : seconds - changed.current.at);
    },
    { still: calm, redraw: sel },
  );
  return (
    <div aria-hidden="true" className="overflow-hidden" style={{ height: STACK_ROWS * cell }}>
      <canvas ref={canvasRef} className="block [image-rendering:pixelated]" />
    </div>
  );
}

/**
 * Does it work with my stack: the tab row is a roster of the stacks Uncoil has a setup guide for.
 * Each tab shows the real first lines of that guide and links to the full steps.
 */
export function Stack() {
  const [i, setI] = useState(0);
  const s = STACKS[i];
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const { done, manual, copy, closeManual } = useCopy();

  const onKey = (e: KeyboardEvent<HTMLButtonElement>, at: number) => {
    const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? at + 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? STACKS.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const n = (next + STACKS.length) % STACKS.length;
    setI(n);
    refs.current[n]?.focus();
  };

  return (
    <section id="stack" className={`scroll-mt-16 bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="mix-stack-title">
      <div className={WRAP}>
        <Eyebrow n="06" on="cream">Your stack</Eyebrow>
        <div className={`${AFTER_EYEBROW} grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:grid-rows-[auto_1fr] lg:gap-x-14 lg:gap-y-0`}>
          <div className="lg:col-start-1 lg:row-start-1">
            <h2 id="mix-stack-title" className={`max-w-[12ch] ${H2}`}>Does it work with my stack?</h2>
            <p className={`mt-6 max-w-md text-black/75 ${BODY}`}>Two SDKs, one for TypeScript and one for Python, and an OpenTelemetry endpoint for everything else. Pick yours to see the first lines.</p>
          </div>

          <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <div className="border-2 border-black bg-[#090909] text-[#eceae3]">
              <div role="tablist" aria-label="Pick your stack" className="grid grid-cols-2 border-b-2 border-black font-mono text-[10px] uppercase tracking-[0.12em] sm:grid-cols-3 sm:text-[11px]">
                {STACKS.map((t, at) => (
                  <button
                    key={t.id}
                    ref={(el) => {
                      refs.current[at] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`stack-tab-${t.id}`}
                    aria-selected={i === at}
                    aria-controls="stack-panel"
                    tabIndex={i === at ? 0 : -1}
                    onClick={() => setI(at)}
                    onKeyDown={(e) => onKey(e, at)}
                    className={`relative min-h-12 px-2 py-3 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d] ${i === at ? "bg-[#eceae3] text-black" : "text-[#eceae3]/60 hover:bg-[#eceae3]/10 hover:text-[#eceae3]"}`}
                  >
                    {t.name}
                    {i === at && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1 bg-[#f4d44d]" />}
                  </button>
                ))}
              </div>
              <div id="stack-panel" role="tabpanel" aria-labelledby={`stack-tab-${s.id}`}>
                <div className="flex items-end justify-between gap-4 border-b border-[#eceae3]/15 px-4 pb-3 pt-5 md:px-6">
                  <p className="min-w-0 font-pixel text-[clamp(1.9rem,3.4vw,3.25rem)] leading-[0.92] tracking-[-0.06em]">{s.name}</p>
                  <p className={`shrink-0 bg-[#f4d44d] px-2 py-1 text-black ${LABEL}`}>{s.language}</p>
                </div>
                <div className="relative">
                  <pre className="min-h-[13.5rem] overflow-x-auto whitespace-pre-wrap break-words p-4 pr-14 font-mono text-[12px] leading-6 md:px-6 md:pr-16"><code>{s.code}</code></pre>
                  <button type="button" onClick={() => copy("stack", s.code)} aria-label={`Copy the ${s.name} code`} className="absolute right-0 top-0 grid size-12 place-items-center hover:bg-[#f4d44d] hover:text-black focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d]">
                    {done === "stack" ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                  </button>
                  {manual === "stack" && <ManualCopy text={s.code} onClose={closeManual} className="right-0 top-12" />}
                  <span className="sr-only" role="status">{done === "stack" ? "Copied" : ""}</span>
                </div>
                {s.install && (
                  <p className="border-t border-[#eceae3]/15 py-3 pl-4 pr-16 font-mono text-[12px] text-[#eceae3]/85 md:px-6">
                    <span className="select-none text-[#f4d44d]/70">$ </span>
                    <span className="break-words">{s.install}</span>
                  </p>
                )}
              </div>
            </div>
            <StackStrip sel={i} />
            <p className="mt-3 min-h-[5.25rem] max-w-xl text-[15px] leading-7 text-black/75 sm:min-h-[3.5rem]">{s.note}</p>
            <Link href={`/integrations/${s.slug}`} className={LINK}>
              {s.name} setup guide <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
          <div className="lg:col-start-1 lg:row-start-2">
            <dl className="mt-6 max-w-md border-t border-[#090909] font-mono text-[12px]">
              <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3 border-b border-black/25 py-2.5">
                <dt className="uppercase tracking-[0.1em] text-black/55">TypeScript</dt>
                <dd className="min-w-0 break-words">npm install @uncoil.dev/sdk</dd>
              </div>
              <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3 border-b border-black/25 py-2.5">
                <dt className="uppercase tracking-[0.1em] text-black/55">Python</dt>
                <dd className="min-w-0 break-words">pip install uncoil-sdk</dd>
              </div>
            </dl>
            <p className={`mt-6 text-black/60 ${LABEL}`}>More setup guides</p>
            <ul className="mt-1 flex max-w-md flex-wrap gap-x-5">
              {MORE_GUIDES.map((g) => (
                <li key={g.slug}>
                  <Link href={`/integrations/${g.slug}`} className={`inline-flex min-h-11 items-center underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>{g.name}</Link>
                </li>
              ))}
            </ul>
            <Link href="/integrations" className={LINK}>
              All integrations <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
