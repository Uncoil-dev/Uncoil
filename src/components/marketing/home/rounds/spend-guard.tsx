"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { motion, useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { Eyebrow } from "../eyebrow";
import { Screen } from "../real/window";
import { useCalm } from "../use-calm";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, DUR, EASE, H2, H3, LABEL, SECTION, WRAP } from "../ui";

// Every stop line below is what the SDK's Spend Guard printed when these runs were played through it.
const LOOP_STOP = "Uncoil guard stopped the run (loop_stop): \"search_docs\" already ran 3 times in a row with the same result. [reason repeated_action; limit 3; reached 3; spent $0.0002, 0 tokens, 4 steps]";
const CAP_STOP = "Uncoil guard stopped the run (cost_cap): The next step could take the run over its cost cap. [reason max_cost_usd; limit $5; reached $5.9; spent $4.72, 570000 tokens, 4 steps]";
const KILL_STOP = "Uncoil guard stopped the run (kill_switch): Agent \"support-agent\" stopped by kill switch. [reason killed; scope agent]";

const INK_PANEL = "border-2 border-[#090909] bg-[#090909] text-[#eceae3]";
const LINK = `inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`;

function DocsLink() {
  return <Link href="/product/runtime-control" className={LINK}>How Spend Guard works <ArrowRight className="size-3.5" aria-hidden="true" /></Link>;
}

function Shell({ id, take, children }: { id: string; take: string; children: ReactNode }) {
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby={id}>
      <div className={WRAP}>
        <Eyebrow n={take} on="cream">Spend Guard</Eyebrow>
        {children}
      </div>
    </section>
  );
}

/** Counts up to `to` once the element is in view; the still end state when motion is reduced. */
function useStepper(to: number, every: number, start: boolean, calm: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!start || calm) return;
    const id = setInterval(() => setN((v) => (v >= to ? v : v + 1)), every);
    return () => clearInterval(id);
  }, [start, calm, to, every]);
  return calm ? to : n;
}

/* ---------- 1 · Loop stop: the run log, line by line ---------- */

const LOOP_ROWS = [
  { name: "gpt-4.1-mini", note: "asks for search_docs" },
  { name: "search_docs", note: "0 results" },
  { name: "search_docs", note: "0 results, same as before" },
  { name: "search_docs", note: "0 results, same as before" },
] as const;

export function SpendLoopLog() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-120px" });
  const n = useStepper(LOOP_ROWS.length + 1, 650, seen, calm);
  return (
    <Shell id="spend-1" take="1">
      <div className={`${AFTER_EYEBROW} grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-14`}>
        <div>
          <h2 id="spend-1" className={H2}>The loop stops on try four, not try four hundred.</h2>
          <p className={`mt-6 max-w-lg text-black/75 ${BODY}`}>Spend Guard checks every step in your code before it starts. Same call, same result, three times in a row: the next one never goes out.</p>
          <p className={`mt-6 w-fit border-2 border-black px-3 py-2 font-mono text-[13px]`}>traceAgent(run, {"{"} guard: &quot;safe&quot; {"}"})</p>
          <div className="mt-6"><DocsLink /></div>
        </div>
        <div ref={ref} className={`${INK_PANEL} self-start shadow-[12px_12px_0_0_#090909]`}>
          <p className={`flex justify-between border-b border-[#eceae3]/20 px-4 py-3 text-[#eceae3]/60 ${LABEL}`}><span>support-agent · one run, step by step</span><span>Example run</span></p>
          <ol className="px-4 py-3 font-mono text-[13px] leading-6">
            {LOOP_ROWS.map((r, i) => (
              <li key={i} className={`grid grid-cols-[2rem_9rem_1fr] gap-2 py-1.5 transition-opacity duration-300 ${i < n ? "opacity-100" : "opacity-0"}`}>
                <span className="text-[#eceae3]/45">{String(i + 1).padStart(2, "0")}</span><span>{r.name}</span><span className="text-[#eceae3]/55">{r.note}</span>
              </li>
            ))}
            <li className={`-mx-2 mt-1 grid grid-cols-[2rem_9rem_1fr] gap-2 bg-[#f4d44d] px-2 py-1.5 text-black transition-opacity duration-300 ${n > LOOP_ROWS.length ? "opacity-100" : "opacity-0"}`}>
              <span>05</span><span>search_docs</span><span>refused before it ran</span>
            </li>
          </ol>
          <p className={`border-t border-[#eceae3]/20 px-4 py-4 font-mono text-[12px] leading-5 text-[#eceae3]/80 transition-opacity duration-500 ${n > LOOP_ROWS.length ? "opacity-100" : "opacity-0"}`}>{LOOP_STOP}</p>
          <p className={`px-4 pb-3 text-[#eceae3]/45 ${LABEL}`}>What the SDK prints when the guard stops the run</p>
        </div>
      </div>
    </Shell>
  );
}

/* ---------- 2 · Cost cap: the meter that refuses the fifth call ---------- */

const CALL = 1.18;
const CAP = 5;
const SCALE = 6;

export function SpendCostMeter() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-120px" });
  const n = useStepper(5, 700, seen, calm);
  const spent = Math.min(n, 4) * CALL;
  return (
    <Shell id="spend-2" take="2">
      <div className={`${AFTER_EYEBROW} flex flex-col justify-between gap-6 md:flex-row md:items-end`}>
        <h2 id="spend-2" className={`max-w-[14ch] ${H2}`}>A five dollar cap means five dollars.</h2>
        <p className={`max-w-md text-black/75 ${BODY}`}>Before each model call, the guard sets aside what the priciest call so far cost. If that would cross your cap, the call is never sent.</p>
      </div>
      <div ref={ref} className={`${AFTER_HEADLINE} ${INK_PANEL} p-5 shadow-[12px_12px_0_0_#090909] md:p-8`}>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className={`text-[#eceae3]/55 ${LABEL}`}>research-agent · spent this run</p>
            <p className="mt-2 font-pixel text-[clamp(3rem,7vw,6rem)] leading-none tracking-[-0.06em] tabular-nums">${spent.toFixed(2)}</p>
          </div>
          <p className={`text-right text-[#eceae3]/55 ${LABEL}`}>Each block is one gpt-4.1 call, $1.18<br />Example run</p>
        </div>
        <div className="relative mt-10 h-24 border-b-2 border-[#eceae3]/40">
          {[0, 1, 2, 3].map((i) => (
            <motion.div key={i} className="absolute bottom-0 h-16 border-2 border-[#090909] bg-[#eceae3]" style={{ left: `${(i * CALL / SCALE) * 100}%`, width: `${(CALL / SCALE) * 100}%` }}
              initial={false} animate={{ opacity: i < n ? 1 : 0, y: i < n ? 0 : 12 }} transition={{ duration: calm ? 0 : DUR.fast, ease: EASE }}>
              <span className={`absolute left-2 top-2 text-black/60 ${LABEL}`}>Call {i + 1}</span>
            </motion.div>
          ))}
          <motion.div className="absolute bottom-0 h-16 border-2 border-[#f4d44d] text-[#f4d44d]" style={{ left: `${(4 * CALL / SCALE) * 100}%`, width: `${(CALL / SCALE) * 100}%` }}
            initial={false} animate={{ opacity: n >= 5 ? 1 : 0 }} transition={{ duration: calm ? 0 : DUR.base, ease: EASE }}>
            <span className={`absolute bottom-2 right-2 text-right ${LABEL}`}>Call 5<br />refused</span>
          </motion.div>
          <div className="absolute -top-2 bottom-0 w-0.5 bg-[#eceae3]" style={{ left: `${(CAP / SCALE) * 100}%` }}>
            <span className={`absolute -top-5 left-2 whitespace-nowrap ${LABEL}`}>Your cap · $5</span>
          </div>
          {[0, 1, 2, 3, 4, 6].map((d) => (
            <span key={d} className={`absolute -bottom-6 -translate-x-1/2 text-[#eceae3]/45 ${LABEL}`} style={{ left: `${(d / SCALE) * 100}%` }}>${d}</span>
          ))}
        </div>
        <p className={`mt-12 border-t border-[#eceae3]/20 pt-4 font-mono text-[12px] leading-5 text-[#eceae3]/80 transition-opacity duration-500 ${n >= 5 ? "opacity-100" : "opacity-0"}`}>{CAP_STOP}</p>
      </div>
      <div className="mt-8"><DocsLink /></div>
    </Shell>
  );
}

/* ---------- 3 · Three switches: cost cap, loop stop, kill switch ---------- */

// Small pixel pictures, one per limit, drawn on an 8 by 8 grid ("#" is a filled cell).
const ICONS = {
  coins: ["..####..", ".#....#.", "..####..", ".#....#.", "..####..", ".#....#.", "..####..", "........"],
  loop: ["..####..", ".#....#.", "#......#", "#...#..#", "#....#.#", ".#..###.", "..##....", "........"],
  switch: ["...##...", "...##...", ".#.##.#.", "#..##..#", "#......#", "#......#", ".#....#.", "..####.."],
} as const;

function PixelIcon({ cells, label }: { cells: readonly string[]; label: string }) {
  return (
    <figure className="flex items-center gap-3">
      <svg viewBox="0 0 8 8" className="size-10 [shape-rendering:crispEdges]" aria-hidden="true">
        {cells.flatMap((row, y) => [...row].map((c, x) => (c === "#" ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#eceae3" /> : null)))}
      </svg>
      <figcaption className={`text-[#eceae3]/70 ${LABEL}`}>{label}</figcaption>
    </figure>
  );
}

const SWITCHES = [
  { icon: ICONS.coins, name: "Cost cap", line: "A ceiling in dollars, tokens, steps or minutes for one run.", stop: "The next step could take the run over its cost cap." },
  { icon: ICONS.loop, name: "Loop stop", line: "Same action, same result, again and again. Or the same error.", stop: "\"search_docs\" already ran 3 times in a row with the same result." },
  { icon: ICONS.switch, name: "Kill switch", line: "Stop one run, one agent or the whole project, from anywhere.", stop: "Agent \"support-agent\" stopped by kill switch." },
] as const;

export function SpendThreeSwitches() {
  return (
    <Shell id="spend-3" take="3">
      <div className={`${AFTER_EYEBROW} flex flex-col justify-between gap-6 md:flex-row md:items-end`}>
        <h2 id="spend-3" className={`max-w-[15ch] ${H2}`}>Three ways a runaway run gets stopped.</h2>
        <div className="max-w-md">
          <p className={`text-black/75 ${BODY}`}>All three are checked in your code before each step, so the model never gets a vote. One line turns on safe defaults:</p>
          <p className="mt-4 w-fit border-2 border-black bg-[#f4d44d] px-3 py-2 font-mono text-[13px] shadow-[4px_4px_0_0_#090909]">guard: &quot;safe&quot; · $5 a run · 100 steps · 3 repeats</p>
        </div>
      </div>
      <ul className={`${AFTER_HEADLINE} grid gap-6 md:grid-cols-3`}>
        {SWITCHES.map((s, i) => (
          <motion.li key={s.name} className="flex flex-col border-2 border-[#090909] shadow-[6px_6px_0_0_#090909]"
            initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-80px" }} transition={{ delay: i * 0.12, duration: DUR.base, ease: EASE }}>
            <div className="bg-[#090909] p-5">
              <PixelIcon cells={s.icon} label={s.name} />
              <p className="mt-6 min-h-[4.5rem] border-l-2 border-[#eceae3]/40 pl-3 font-mono text-[12px] leading-5 text-[#eceae3]/85">{s.stop}</p>
              <p className={`mt-3 text-[#eceae3]/45 ${LABEL}`}>The stop message, word for word</p>
            </div>
            <div className="flex-1 p-5">
              <h3 className={H3}>{s.name}</h3>
              <p className="mt-3 text-[15px] leading-6 text-black/75">{s.line}</p>
            </div>
          </motion.li>
        ))}
      </ul>
      <div className="mt-8"><DocsLink /></div>
    </Shell>
  );
}

/* ---------- 4 · Kill switch: stop a whole agent at once ---------- */

const SCOPES = [
  { key: "run", label: "One run", target: "run_7f3a", body: '{ "scope": "run", "target": "run_7f3a" }', hits: [0] },
  { key: "agent", label: "One agent", target: "support-agent", body: '{ "scope": "agent", "target": "support-agent" }', hits: [0, 1, 2] },
  { key: "project", label: "Everything", target: "the project", body: '{ "scope": "project" }', hits: [0, 1, 2, 3] },
] as const;

const RUNS = [
  { id: "run_7f3a", agent: "support-agent" },
  { id: "run_7f3b", agent: "support-agent" },
  { id: "run_7f3c", agent: "support-agent" },
  { id: "run_91e0", agent: "refund-agent" },
] as const;

export function SpendKillSwitch() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-120px" });
  const [scope, setScope] = useState<0 | 1 | 2>(1);
  const [off, setOff] = useState(false);
  useEffect(() => {
    if (!seen) return;
    const id = setTimeout(() => setOff(true), calm ? 0 : 1600);
    return () => clearTimeout(id);
  }, [seen, calm]);
  const s = SCOPES[scope];
  return (
    <Shell id="spend-4" take="4">
      <div className={`${AFTER_EYEBROW} grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-14`}>
        <div>
          <h2 id="spend-4" className={H2}>One switch stops every run of an agent.</h2>
          <p className={`mt-6 max-w-lg text-black/75 ${BODY}`}>Flip it for one run, one agent or the whole project. Guarded runs check it every two seconds and stop, and the agent stays stopped until you clear it.</p>
          <div className="mt-8 flex flex-wrap gap-2" role="group" aria-label="What to stop">
            {SCOPES.map((o, i) => (
              <button key={o.key} type="button" aria-pressed={i === scope} onClick={() => { setScope(i as 0 | 1 | 2); setOff(false); }}
                className={`min-h-11 border-2 border-black px-4 font-mono text-[12px] uppercase tracking-[0.12em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${i === scope ? "bg-[#090909] text-[#eceae3]" : "hover:bg-black/5"}`}>{o.label}</button>
            ))}
          </div>
          <button type="button" onClick={() => setOff((v) => !v)} aria-pressed={off}
            className="mt-6 flex min-h-14 items-center gap-4 border-2 border-black bg-[#f4d44d] px-5 font-mono text-[12px] uppercase tracking-[0.14em] shadow-[5px_5px_0_0_#090909] transition-transform hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]">
            <span aria-hidden="true" className="relative h-6 w-11 border-2 border-black bg-[#eceae3]"><span className={`absolute top-0.5 size-4 bg-black transition-[left] duration-300 ${off ? "left-[1.4rem]" : "left-0.5"}`} /></span>
            {off ? `Stopped: ${s.target}` : `Stop ${s.target}`}
          </button>
          <p className={`mt-6 text-black/55 ${LABEL}`}>Remote switch on Pro and Team · in code on every plan</p>
        </div>
        <div ref={ref} className={`${INK_PANEL} self-start shadow-[12px_12px_0_0_#090909]`}>
          <p className={`flex justify-between border-b border-[#eceae3]/20 px-4 py-3 text-[#eceae3]/60 ${LABEL}`}><span>Runs in progress</span><span>Example runs</span></p>
          <ul className="px-4 py-2 font-mono text-[13px]">
            {RUNS.map((r, i) => {
              const hit = off && (s.hits as readonly number[]).includes(i);
              return (
                <li key={r.id} className="grid grid-cols-[6rem_9rem_1fr] items-center gap-2 border-b border-[#eceae3]/10 py-3 last:border-0">
                  <span>{r.id}</span><span className="text-[#eceae3]/60">{r.agent}</span>
                  <span className={`justify-self-end ${LABEL} ${hit ? "text-[#eceae3]" : "text-[#eceae3]/55"}`}>
                    {hit ? "■ stopped" : <><span className={`mr-2 inline-block size-2 bg-[#eceae3]/70 ${calm ? "" : "animate-pulse"}`} />running</>}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="border-t border-[#eceae3]/20 px-4 py-4 font-mono text-[12px] leading-5 text-[#eceae3]/80">
            <p className="text-[#eceae3]/50">POST /api/guard/halts</p>
            <p>{s.body}</p>
            <p className={`mt-3 transition-opacity duration-500 ${off && scope === 1 ? "opacity-100" : "opacity-0"}`}>{KILL_STOP}</p>
          </div>
        </div>
      </div>
      <div className="mt-8"><DocsLink /></div>
    </Shell>
  );
}

/* ---------- 5 · Watch first: try the cap on real spend before it stops anything ---------- */

const MODES = [
  { key: "watch", label: "Watch", line: "dryRun: true", result: "The run carries on. One guard_stop step marked dry_run lands in the trace, at the call that would have crossed $5." },
  { key: "enforce", label: "Enforce", line: "dryRun: false", result: "The call that would cross $5 is never sent. The run stops and the trace shows why, with what it had spent." },
] as const;

export function SpendWatchFirst() {
  const [mode, setMode] = useState(0);
  const m = MODES[mode];
  return (
    <Shell id="spend-5" take="5">
      <div className={`${AFTER_EYEBROW} flex flex-col justify-between gap-6 md:flex-row md:items-end`}>
        <h2 id="spend-5" className={`max-w-[15ch] ${H2}`}>Pick the cap from what you really spend.</h2>
        <p className={`max-w-md text-black/75 ${BODY}`}>Look at a normal month first. Then watch what the cap would do on live runs before you let it stop one.</p>
      </div>
      <div className={`${AFTER_HEADLINE} grid gap-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-12`}>
        <Screen src="/images/product-screens/costs-2.webp" width={2000} height={1101} title="Costs · support-agent · 30 days"
          alt="The cost dashboard for one agent over 30 days: total cost, cost per trace and per day, a bar for each day, and spend by model and by agent." />
        <div className="self-center">
          <div className="flex border-2 border-black" role="group" aria-label="Guard mode">
            {MODES.map((o, i) => (
              <button key={o.key} type="button" aria-pressed={i === mode} onClick={() => setMode(i)}
                className={`min-h-12 flex-1 font-mono text-[12px] uppercase tracking-[0.14em] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#090909] ${i === mode ? "bg-[#090909] text-[#eceae3]" : "hover:bg-black/5"}`}>{o.label}</button>
            ))}
          </div>
          <div className="mt-6 border-l-4 border-black pl-5">
            <p className="font-mono text-[13px]">guard: {"{"} maxCostUsd: 5, {m.line} {"}"}</p>
            <motion.p key={m.key} className="mt-4 text-[17px] leading-7" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: DUR.fast, ease: EASE }}>{m.result}</motion.p>
          </div>
          <div className="mt-8"><DocsLink /></div>
        </div>
      </div>
    </Shell>
  );
}

export const SPEND_TAKES = [SpendLoopLog, SpendCostMeter, SpendThreeSwitches, SpendKillSwitch, SpendWatchFirst] as const;
