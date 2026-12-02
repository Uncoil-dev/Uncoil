"use client";

import { useEffect, useRef, useState } from "react";
import { plans } from "@/lib/pricing-plans";
import { CREAM, INK, YELLOW } from "@/components/marketing/home/pixels";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";
import { LABEL } from "@/components/marketing/home/ui";
import { RUN_STEPS, SpanWalk } from "./span-walk";

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const runsOn = (planIndex: number, perRun: number) => Math.floor(plans[planIndex].spanLimit / perRun);

/** A clock that restarts every `period` seconds; `calm` holds it at `rest`. */
function useLoopClock(period: number, calm: boolean, rest: number) {
  const [t, setT] = useState(rest);
  useEffect(() => {
    if (calm) return;
    const start = performance.now();
    const id = window.setInterval(() => setT(((performance.now() - start) / 1000) % period), 80);
    return () => window.clearInterval(id);
  }, [calm, period]);
  return calm ? rest : t;
}

// ── Pick your agent ────────────────────────────────────────────────────────────────────────

/** Three example runs of different sizes; the step lists are illustrations, not measurements. */
const AGENTS = [
  { name: "Chatbot", steps: ["Agent", "Model"], line: "A plain chatbot: the run and one model call. Two spans." },
  { name: "Support agent", steps: [...RUN_STEPS], line: "Looks up the order, searches the docs, answers. Nine spans." },
  { name: "Research agent", steps: ["Agent", "Model", "Search", "Search", "Search", "Model", "Fetch", "Fetch", "Fetch", "Fetch", "Model", "Tool", "Model", "Model"], line: "Searches, reads pages, writes it up. Fourteen spans." },
] as const;

export function AgentPicker() {
  const [at, setAt] = useState(1);
  const a = AGENTS[at];
  const per = a.steps.length;
  return (
    <div>
      <div role="tablist" aria-label="Pick an agent" className={`flex w-fit flex-wrap border-l-2 border-t-2 border-[#eceae3] ${LABEL}`}>
        {AGENTS.map((g, i) => (
          <button key={g.name} type="button" role="tab" aria-selected={i === at} onClick={() => setAt(i)} className={`min-h-12 border-b-2 border-r-2 border-[#eceae3] px-5 transition-colors ${i === at ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/10"}`}>
            {g.name}
          </button>
        ))}
      </div>
      <div className="mt-10"><SpanWalk key={a.name} steps={a.steps} line={a.line} /></div>
      <div className="mt-8 grid border-l-2 border-t-2 border-[#eceae3] sm:grid-cols-3">
        {[0, 1, 2].map((p) => (
          <div key={p} className={`border-b-2 border-r-2 border-[#eceae3] p-5 ${p === 0 ? "bg-[#eceae3] text-[#090909]" : ""}`}>
            <p className={`opacity-70 ${LABEL}`}>{plans[p].name} · {plans[p].spans} spans</p>
            <p className="mt-3 font-pixel text-[2.25rem] leading-none tracking-[-0.06em]">{fmt(runsOn(p, per))} <span className="text-[0.5em]">runs a month</span></p>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Receipt ────────────────────────────────────────────────────────────────────────────────

const RECEIPT = [
  ["support-agent", "run"],
  ["llm.chat", "model"],
  ["order.lookup", "tool"],
  ["llm.chat", "model"],
  ["docs.search", "tool"],
  ["llm.chat", "model"],
  ["refund.issue", "tool"],
  ["llm.chat", "model"],
  ["llm.chat", "model"],
] as const;

/** A receipt prints one line per step of a run, totals the spans, then shows what each plan covers. */
export function SpanReceipt() {
  const calm = useCalm();
  const period = 11;
  const t = useLoopClock(period, calm, period - 0.1);
  const printed = Math.min(RECEIPT.length, Math.floor(t / 0.45));
  const totals = t > RECEIPT.length * 0.45 + 0.4;
  const plansIn = Math.max(0, Math.min(3, Math.floor((t - RECEIPT.length * 0.45 - 1) / 0.6)));
  const row = "flex items-baseline justify-between gap-4 font-mono text-[13px] leading-7";
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
      <div className="lg:pt-4">
        <p className="font-pixel text-[clamp(3.5rem,7vw,6rem)] leading-[0.8] tracking-[-0.08em]">
          <span className="text-[#f4d44d]">{printed}</span> <span className="text-[0.55em]">{printed === 1 ? "span" : "spans"}</span>
        </p>
        <p className="mt-6 max-w-sm text-[15px] leading-6 text-[#eceae3]/70">Every line on the receipt is one step your agent took in one run. Each step is one span, and plans are sized by spans a month.</p>
      </div>
      <div className="mx-auto w-full max-w-[440px]">
        {/* The printer's slot. */}
        <div className="h-4 border-2 border-[#eceae3] bg-[#090909]" aria-hidden="true" />
        <div className="mx-3 bg-[#eceae3] px-6 pb-4 pt-5 text-[#090909] [clip-path:polygon(0_0,100%_0,100%_calc(100%-8px),95%_100%,90%_calc(100%-8px),85%_100%,80%_calc(100%-8px),75%_100%,70%_calc(100%-8px),65%_100%,60%_calc(100%-8px),55%_100%,50%_calc(100%-8px),45%_100%,40%_calc(100%-8px),35%_100%,30%_calc(100%-8px),25%_100%,20%_calc(100%-8px),15%_100%,10%_calc(100%-8px),5%_100%,0_calc(100%-8px))]">
          <p className={`flex justify-between ${LABEL}`}><span>Uncoil · one run</span><span className="opacity-60">example</span></p>
          <div className="my-3 border-t-2 border-dashed border-[#090909]/40" />
          <ul aria-label="Steps in one run">
            {RECEIPT.map(([name, kind], i) => (
              <li key={i} className={`${row} transition-opacity duration-150 ${i < printed ? "opacity-100" : "opacity-0"}`}>
                <span>{name} <span className="opacity-50">{kind}</span></span>
                <span>1 span</span>
              </li>
            ))}
          </ul>
          <div className={`transition-opacity duration-200 ${totals ? "opacity-100" : "opacity-0"}`}>
            <div className="my-3 border-t-2 border-[#090909]" />
            <p className={`${row} text-[16px] font-medium`}><span>Total</span><span>{RECEIPT.length} spans</span></p>
            <div className="my-3 border-t-2 border-dashed border-[#090909]/40" />
            {[0, 1, 2].map((p) => (
              <p key={p} className={`${row} transition-opacity ${p < plansIn ? "opacity-100" : "opacity-0"}`}>
                <span>{plans[p].name} <span className="opacity-50">{plans[p].spans}</span></span>
                <span className={p === 0 ? "bg-[#f4d44d] px-1.5" : ""}>{fmt(runsOn(p, RECEIPT.length))} runs/mo</span>
              </p>
            ))}
          </div>
          <div className="h-3" />
        </div>
      </div>
    </div>
  );
}

// ── Jar ────────────────────────────────────────────────────────────────────────────────────

const JAR_PERIOD = 13;
const MAX_SPANS = 2_400_000;
/** Spans in the jar at time `t`: one run built block by block, then runs pouring in faster and faster. */
function spansAt(t: number) {
  if (t < 3) return Math.min(9, Math.floor(t / 0.28));
  const k = Math.min(1, (t - 3) / 7);
  return 9 * Math.round(Math.exp(k * Math.log(MAX_SPANS / 9)));
}
const level = (spans: number) => (spans <= 0 ? 0 : Math.log10(spans) / Math.log10(MAX_SPANS));
const JAR_TOP = 0.12;
const JAR_BOTTOM = 0.94;

export function SpanJar() {
  const calm = useCalm();
  const t = useLoopClock(JAR_PERIOD, calm, 11);
  const ref = useRef<HTMLCanvasElement>(null);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const spans = spansAt(t);
  const runs = t < 3 ? 0 : spans / 9;
  const covering = plans.find((p) => spans <= p.spanLimit);

  useGridCanvas(
    ref,
    ({ px, seconds }) => {
      const now = tRef.current;
      px.clear(INK);
      const top = Math.round(px.h * JAR_TOP);
      const bottom = Math.round(px.h * JAR_BOTTOM);
      const jw = Math.min(46, Math.round(px.w * 0.42));
      const jx = Math.round(px.w / 2 - jw / 2);
      const yOf = (f: number) => Math.round(bottom - f * (bottom - top));
      const s = spansAt(now);
      const surface = yOf(level(s));
      // Contents: cream, with a yellow top layer while it is still filling.
      if (now >= 3) {
        px.rect(jx + 1, surface, jw - 2, bottom - surface, CREAM);
        px.rect(jx + 1, surface, jw - 2, 1, YELLOW);
      }
      // Plan lines, dashed across the jar and out to the label on the right.
      plans.forEach((p) => {
        const y = yOf(level(p.spanLimit));
        for (let x = jx + 1; x < px.w - 2; x += 3) px.rect(x, y, 2, 1, y >= surface && x < jx + jw && now >= 3 ? INK : CREAM);
      });
      // Glass: walls and a lip.
      px.rect(jx, top - 2, 1, bottom - top + 3, CREAM);
      px.rect(jx + jw - 1, top - 2, 1, bottom - top + 3, CREAM);
      px.rect(jx, bottom + 1, jw, 1, CREAM);
      px.rect(jx - 2, top - 3, 3, 1, CREAM);
      px.rect(jx + jw - 1, top - 3, 3, 1, CREAM);
      // The first run, built span by span over the jar, then dropped in as one block.
      if (now < 3.6) {
        const n = Math.min(9, Math.floor(now / 0.28));
        const merge = Math.max(0, Math.min(1, (now - 2.6) / 0.4));
        const cx = px.w / 2;
        for (let i = 0; i < n; i++) {
          const bx = cx - 22 + i * 5;
          px.rect(Math.round(bx + (cx - 2 - bx) * merge), top - 10 + Math.round(Math.max(0, now - 3) * 60), 4, 4, i === n - 1 && merge === 0 ? YELLOW : CREAM);
        }
      } else if (now < 10) {
        // Runs pouring in.
        for (let k = 0; k < 8; k++) {
          const phase = (seconds * (1.5 + k * 0.17) + k * 0.31) % 1;
          const x = jx + 3 + ((k * 37 + Math.floor(seconds * 1.5 + k)) * 13) % (jw - 8);
          const y = top - 12 + phase * (surface - top + 10);
          if (y < surface - 3) px.rect(Math.round(x), Math.round(y), 3, 3, CREAM);
        }
      }
    },
    { still: calm, redraw: Math.round(t * 10) },
  );

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center">
      <div>
        <p className="font-pixel text-[clamp(3.5rem,7vw,6rem)] leading-[0.8] tracking-[-0.08em] tabular-nums">
          <span className="text-[#f4d44d]">{fmt(spans)}</span> <span className="text-[0.5em]">spans</span>
        </p>
        <p className={`mt-4 text-[#eceae3]/70 ${LABEL}`}>{t < 3 ? "Building one run, step by step" : `${fmt(runs)} runs of 9 steps`}</p>
        <p className="mt-8 max-w-sm text-[15px] leading-6 text-[#eceae3]/70">One run of a support agent is 9 spans. Fill a month with runs and the jar shows which plan holds it. Free holds about {fmt(runsOn(0, 9))} runs.</p>
        <p className="mt-6 font-pixel text-[2.5rem] leading-none tracking-[-0.06em]">{covering ? covering.name : "Enterprise"}</p>
        <p className={`mt-2 text-[#eceae3]/55 ${LABEL}`}>Holds this month</p>
      </div>
      <div className="relative h-[360px] md:h-[420px]" aria-hidden="true">
        <canvas ref={ref} className="block [image-rendering:pixelated]" />
        {plans.map((p) => (
          <span key={p.id} className={`absolute right-0 -translate-y-full pb-1 ${LABEL} ${covering?.id === p.id ? "text-[#f4d44d]" : "text-[#eceae3]/60"}`} style={{ top: `${(JAR_BOTTOM - level(p.spanLimit) * (JAR_BOTTOM - JAR_TOP)) * 100}%` }}>
            {p.name} · {p.spans}
          </span>
        ))}
      </div>
    </div>
  );
}
