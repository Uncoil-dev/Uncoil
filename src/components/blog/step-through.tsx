"use client";

import { useEffect, useId, useRef, useState } from "react";

export type Step = { lines: string; label: string; text: string };

/** Line numbers named by "3", "3-5" or "3,7-8", as a set (1-based). */
export function lineSet(spec: string): Set<number> {
  const out = new Set<number>();
  for (const part of spec.split(",")) {
    const [a, b] = part.split("-").map((n) => parseInt(n.trim(), 10));
    if (Number.isNaN(a)) continue;
    for (let i = a; i <= (Number.isNaN(b ?? NaN) ? a : b); i++) out.add(i);
  }
  return out;
}

const STEP_MS = 2600;

/** Steps through a run one move at a time: each step lights the code lines it reads and says why. */
export function StepThrough({ title, note, code, steps }: { title: string; note?: string; code: string[]; steps: Step[] }) {
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const id = useId();
  const pre = useRef<HTMLPreElement>(null);

  // Keep the lit lines in view by scrolling the code box itself, never the page.
  useEffect(() => {
    const box = pre.current;
    const line = box?.querySelector<HTMLElement>("[data-lit]");
    if (!box || !line) return;
    const top = line.offsetTop - box.clientHeight / 2 + line.offsetHeight / 2;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ top: Math.max(0, top), behavior: smooth ? "smooth" : "auto" });
  }, [at]);

  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => {
      if (at >= steps.length - 1) setPlaying(false);
      else setAt(at + 1);
    }, STEP_MS);
    return () => clearTimeout(t);
  }, [playing, at, steps.length]);

  const step = steps[at];
  if (!step) return null;
  const lit = lineSet(step.lines);
  const play = () => {
    if (at >= steps.length - 1) setAt(0);
    setPlaying(!playing);
  };

  return (
    <figure className="blog-wide not-prose my-14 border-2 border-[#090909] bg-[#eceae3] text-[#090909] shadow-[8px_8px_0_0_#090909]">
      <div className="flex flex-wrap items-center gap-3 border-b-2 border-[#090909] px-4 py-3 md:px-6">
        <button
          type="button"
          onClick={play}
          aria-label={playing ? "Pause" : "Play the steps"}
          className="grid size-9 place-items-center bg-[#f4d44d] shadow-[3px_3px_0_0_#090909] transition-transform duration-300 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]"
        >
          <span aria-hidden="true" className="font-mono text-xs">{playing ? "❚❚" : "▶"}</span>
        </button>
        <p id={`${id}-t`} className="m-0 font-[family-name:var(--font-geist-pixel-square)] text-[1.35rem] leading-none tracking-[-0.04em]">{title}</p>
        <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.16em] text-[#090909]/55">Step {at + 1} / {steps.length}</span>
      </div>

      <ol aria-labelledby={`${id}-t`} className="m-0 flex list-none gap-1 border-b-2 border-[#090909] p-2 md:px-6">
        {steps.map((s, i) => (
          <li key={s.label} className="min-w-0 flex-1">
            <button
              type="button"
              aria-current={i === at ? "step" : undefined}
              onClick={() => {
                setPlaying(false);
                setAt(i);
              }}
              className={`block w-full px-2 py-1.5 text-left font-mono text-[10px] uppercase tracking-[0.12em] transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#090909] ${i === at ? "bg-[#090909] text-[#eceae3]" : i < at ? "bg-[#090909]/15" : "hover:bg-[#090909]/10"}`}
            >
              <span className="block truncate">{i + 1}. {s.label}</span>
            </button>
          </li>
        ))}
      </ol>

      <div className="grid md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <pre ref={pre} className="relative m-0 max-h-[26rem] overflow-auto bg-[#090909] py-3 font-mono text-[12px] leading-[1.7] text-[#eceae3]/45" aria-label="Example trace document">
          {code.map((line, i) => (
            <span key={i} data-lit={lit.has(i + 1) || undefined} className={`flex pr-4 transition-colors duration-300 ${lit.has(i + 1) ? "bg-[#f4d44d]/15 text-[#eceae3] shadow-[inset_3px_0_0_#f4d44d]" : ""}`}>
              <span aria-hidden="true" className="w-9 shrink-0 select-none pr-3 text-right text-[#eceae3]/30">{i + 1}</span>
              <span className="whitespace-pre">{line}</span>
            </span>
          ))}
        </pre>
        <div className="flex flex-col border-t-2 border-[#090909] p-5 md:border-t-0 md:border-l-2 md:p-6" aria-live="polite">
          <p className="m-0 font-mono text-[10px] uppercase tracking-[0.16em] text-[#090909]/55">Step {at + 1} · {step.label}</p>
          <p className="m-0 mt-3 text-[16px] leading-relaxed">{step.text}</p>
          <div className="mt-auto flex gap-2 pt-6">
            {[
              ["Back", at - 1],
              ["Next", at + 1],
            ].map(([label, to]) => (
              <button
                key={label}
                type="button"
                disabled={(to as number) < 0 || (to as number) >= steps.length}
                onClick={() => {
                  setPlaying(false);
                  setAt(to as number);
                }}
                className="min-h-9 border-2 border-[#090909] px-3 font-mono text-[10px] uppercase tracking-[0.16em] transition-colors duration-300 hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] disabled:pointer-events-none disabled:opacity-30"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
      {note ? <figcaption className="border-t-2 border-[#090909] px-4 py-3 font-mono text-[10px] uppercase tracking-[0.16em] text-[#090909]/55 md:px-6">{note}</figcaption> : null}
    </figure>
  );
}
