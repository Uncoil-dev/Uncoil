"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Eyebrow } from "./eyebrow";
import { useCase } from "./case-state";
import { alertPanel, askPanel, costPanel, PLAN_NOTES } from "./signup-panels";
import { AFTER_EYEBROW, BODY, H2, H3, LABEL, SECTION, WRAP } from "./ui";
import { clamp01 } from "./math";
import { useCalm } from "./use-calm";
import { useCell, useGridCanvas } from "./use-grid";
import { drawTrail, SETTLE } from "./trail-art";
import { RAIL, trailLayout } from "./trail-layout";

/** The window every panel is drawn in: the product's frame in the page's ink, with a title bar. */
function Frame({ where, status, note, children }: { where: string; status: string; note: string; children: ReactNode }) {
  return (
    <figure className="min-w-0">
      <div className="border-2 border-[#090909] bg-[#090909] text-[#eceae3]">
        <div className="flex items-center justify-between gap-3 border-b border-[#eceae3]/15 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#eceae3]/60">
          <span className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="flex gap-1">
              <span className="size-2 bg-[#eceae3]/30" />
              <span className="size-2 bg-[#eceae3]/30" />
              <span className="size-2 bg-[#eceae3]/30" />
            </span>
            <span className="truncate">{where}</span>
          </span>
          <span className="shrink-0 text-[#f4d44d]">{status}</span>
        </div>
        {children}
      </div>
      <figcaption className={`mt-3 text-black/55 ${LABEL}`}>{note}</figcaption>
    </figure>
  );
}

function CostScreen() {
  const c = useCase();
  const p = costPanel(c);
  const max = p.rows.reduce((m, r) => (r.share > m.share ? r : m), p.rows[0]);
  return (
    <Frame where={`Costs › ${c.agent} › ${c.runId}`} status={`${p.calls} model calls`} note="The Costs screen · example data">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b border-[#eceae3]/15 px-4 py-5 md:px-6">
        <p className="font-pixel text-[clamp(3.4rem,7vw,5.75rem)] leading-[0.85] tracking-[-0.08em]">{p.total}</p>
        <p className={`pb-1 text-[#eceae3]/60 ${LABEL}`}>this run · {p.tokens.toLocaleString("en-US")} tokens</p>
      </div>
      <ol aria-label="Cost of each model call" className="px-4 py-3 md:px-6">
        {p.rows.map((r, i) => {
          const g = p.retries;
          const inGroup = g !== null && i >= g.from;
          return (
            <li key={r.id} className={g && i === g.from ? "mt-3" : g && i === g.from - 1 ? "mb-1" : ""}>
              {g && i === g.from && <p className={`mb-1.5 pl-[calc(1.5rem+0.75rem)] text-[#f4d44d] ${LABEL}`}>{g.label}</p>}
              <div className="relative grid grid-cols-[1.5rem_minmax(0,1fr)_3.5rem] items-center gap-3 py-1.5 font-mono text-[11px]">
                {inGroup && (
                  // The bracket: a yellow rule down the group's left edge with a tick at the top and the bottom.
                  <span aria-hidden="true" className={`absolute -left-3 w-2 border-l-2 border-[#f4d44d] ${i === g.from ? "top-0 border-t-2 " : "top-0 "}${i === g.from + g.count - 1 ? "bottom-0 border-b-2" : "bottom-0"}`} />
                )}
                <span className="text-[#eceae3]/50">{String(r.n).padStart(2, "0")}</span>
                <span aria-hidden="true" className="h-4 bg-[#eceae3]/10">
                  <span className={`block h-full ${r === max ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`} style={{ width: `${Math.max(4, Math.round(r.share * 100))}%` }} />
                </span>
                <span className="text-right tabular-nums">{r.label}</span>
              </div>
            </li>
          );
        })}
      </ol>
    </Frame>
  );
}

function AlertScreen() {
  const c = useCase();
  const a = alertPanel(c);
  return (
    <Frame where={`Alerts › ${c.agent}`} status="1 alert open" note="The Alerts screen and the message it sends · example data">
      <div className="border-b border-[#eceae3]/15 px-4 py-4 md:px-6">
        <p className={`text-[#eceae3]/55 ${LABEL}`}>Rule</p>
        <p className="mt-2 font-mono text-[13px]">{a.rule.name}: more than {a.rule.limit} in {a.rule.window}</p>
        <p className="mt-1 font-mono text-[11px] text-[#eceae3]/60">Sends to {a.rule.to}. Checked about every five minutes.</p>
      </div>
      <div className="border-b border-[#eceae3]/15 px-4 py-4 shadow-[inset_4px_0_0_#f4d44d] md:px-6">
        <p className={`flex items-center justify-between gap-3 text-[#eceae3]/55 ${LABEL}`}>
          <span>Alert · open</span>
          <span>{a.runId}</span>
        </p>
        <p className="mt-2 text-[15px] leading-6">{a.message}</p>
      </div>
      <div className="px-4 py-4 md:px-6">
        <p className={`text-[#eceae3]/55 ${LABEL}`}>In Slack, at the same moment</p>
        <div className="mt-3 border-l-2 border-[#eceae3]/40 pl-4 font-mono text-[12px] leading-6">
          <p>Uncoil · {a.rule.name}</p>
          <p className="text-[#eceae3]/70">{a.agent} · {a.runId}</p>
          <p className="break-words text-[#ff4d3d]">{a.step}: {a.error}</p>
        </div>
      </div>
    </Frame>
  );
}

function AskScreen() {
  const c = useCase();
  const a = askPanel(c);
  return (
    <Frame where={`Ask AI › on ${c.runId}`} status="example answer" note="Ask AI on a run · example data">
      <div className="border-b border-[#eceae3]/15 px-4 py-4 md:px-6">
        <p className={`text-[#eceae3]/55 ${LABEL}`}>Ready-made questions</p>
        <ul className="mt-3 flex flex-wrap gap-2 font-mono text-[11px]">
          {a.questions.map((q) => (
            <li key={q} className={`px-2 py-1 ${q === a.question ? "bg-[#f4d44d] text-black" : "border border-[#eceae3]/30 text-[#eceae3]/80"}`}>{q}</li>
          ))}
        </ul>
        <p aria-hidden="true" className="mt-3 flex items-center justify-between gap-3 border border-[#eceae3]/30 px-3 py-2.5 font-mono text-[11px] text-[#eceae3]/50">
          <span>Ask anything about this run</span>
          <span className="bg-[#eceae3]/10 px-1.5 text-[#eceae3]/70">Pro</span>
        </p>
      </div>
      <div className="px-4 py-5 md:px-6">
        <p className={`text-[#eceae3]/55 ${LABEL}`}>{a.question}</p>
        <p className="mt-3 border-l-4 border-[#f4d44d] pl-4 text-[15px] leading-7 text-[#eceae3]/90">{a.answer}</p>
      </div>
    </Frame>
  );
}

const PANELS: readonly { n: string; label: string; title: string; line: string; plan: () => string | null; href: string; cta: string; screen: () => ReactNode }[] = [
  {
    n: "1",
    label: "Cost",
    title: "What each run cost.",
    line: "Every model call carries its tokens and its price, and the Costs page adds them up per model, per day and per tool.",
    plan: PLAN_NOTES.cost,
    href: "/product/cost-dashboard",
    cta: "Cost dashboard",
    screen: () => <CostScreen />,
  },
  {
    n: "2",
    label: "Alerts",
    title: "Told when a run fails.",
    line: "Set a limit on failed runs, spend, slow runs or silence, and get an email, a Slack message or a webhook when it is crossed.",
    plan: PLAN_NOTES.alerts,
    href: "/product/failures",
    cta: "Failures and alerts",
    screen: () => <AlertScreen />,
  },
  {
    n: "3",
    label: "Ask AI",
    title: "Ask the run.",
    line: "Open a run and ask what went wrong, which step was slowest or where the cost came from. The answer points at the steps.",
    plan: PLAN_NOTES.ask,
    href: "/product/trace-viewer",
    cta: "Trace viewer",
    screen: () => <AskScreen />,
  },
];

/**
 * What a visitor sees after signing up, beyond the trace view: the three things people pay for.
 * Each is the example run seen through one screen, with the plan it needs.
 */
export function AfterSignup() {
  const calm = useCalm();
  const cell = useCell();
  const listRef = useRef<HTMLDivElement>(null);
  const numeralRefs = useRef<(HTMLParagraphElement | null)[]>([]);
  const rowRefs = useRef<(HTMLElement | null)[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Each numeral's centre, in cells from the top of the list; measured again whenever the list resizes.
  const [centers, setCenters] = useState<number[]>([]);
  const seen = useRef<boolean[]>([false, false, false]);
  const started = useRef<(number | null)[]>([null, null, null]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      const top = list.getBoundingClientRect().top;
      setCenters(numeralRefs.current.map((n) => (n ? Math.round((n.getBoundingClientRect().top + n.offsetHeight / 2 - top) / cell) : 0)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(list);
    return () => ro.disconnect();
  }, [cell]);

  // A row's plate settles the first time its row is well inside the screen, and never again.
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          seen.current[rowRefs.current.indexOf(e.target as HTMLElement)] = true;
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -20% 0px" },
    );
    rowRefs.current.forEach((r) => r && io.observe(r));
    return () => io.disconnect();
  }, []);

  const layout = centers.length === PANELS.length ? trailLayout(centers) : null;
  useGridCanvas(
    canvasRef,
    ({ px, seconds }) => {
      if (!layout) return px.clear(0);
      const progress = PANELS.map((_, i) => {
        if (calm) return 1;
        if (seen.current[i] && started.current[i] === null) started.current[i] = seconds;
        const at = started.current[i];
        return at === null ? 0 : clamp01((seconds - at) / SETTLE);
      });
      drawTrail(px, layout, progress);
    },
    { still: calm, redraw: centers.join() },
  );

  return (
    <section id="after-signup" className={`scroll-mt-16 bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="mix-after-title">
      <div className={WRAP}>
        <Eyebrow n="04" on="cream">After you sign up</Eyebrow>
        <h2 id="mix-after-title" className={`${AFTER_EYEBROW} max-w-[16ch] ${H2}`}>What you see after you sign up.</h2>
        <p className={`mt-6 max-w-xl text-black/75 ${BODY}`}>The trace view is where you find the step. These three screens are what you keep open after that. All three show the run from this page.</p>
        <div ref={listRef} className="relative mt-10 md:mt-14">
          <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 z-10 overflow-hidden" style={{ width: RAIL * cell }}>
            <canvas ref={canvasRef} className="block [image-rendering:pixelated]" />
          </div>
          {PANELS.map((p, i) => (
            <article
              key={p.n}
              ref={(el) => {
                rowRefs.current[i] = el;
              }}
              style={{ paddingLeft: (RAIL + 2) * cell }}
              className="grid gap-6 border-t-2 border-[#090909] py-8 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:gap-14 lg:py-12"
            >
              <div className="min-w-0">
                <p
                  ref={(el) => {
                    numeralRefs.current[i] = el;
                  }}
                  aria-hidden="true"
                  className="font-pixel text-[clamp(5rem,11vw,9rem)] leading-[0.8] tracking-[-0.08em]"
                >
                  {p.n}
                </p>
                <p className={`mt-4 text-black/60 ${LABEL}`}>{p.label}</p>
                <h3 className={`mt-2 ${H3}`}>{p.title}</h3>
                <p className="mt-4 max-w-sm text-[15px] leading-7 text-black/75">{p.line}</p>
                <p className={`mt-5 w-fit bg-[#f4d44d] px-2 py-1 text-black ${LABEL}`}>{p.plan()}</p>
                <Link href={p.href} className={`mt-3 inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>
                  {p.cta} <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </div>
              {p.screen()}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
