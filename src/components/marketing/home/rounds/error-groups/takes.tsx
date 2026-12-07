"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, MousePointer2 } from "lucide-react";
import { useCalm } from "../../use-calm";
import { AFTER_HEADLINE, EASE, H3, LABEL, SECTION, WRAP } from "../../ui";
import { GROUPS, RAW } from "./data";
import { Frame, Head, Panel, RowCrop, rowBox } from "./parts";

const EXAMPLE = "Example answer. Ask AI writes one for your own run.";

/** Steps `at` through 0..n-1 every `ms`, paused while held or for reduced motion. */
function useCycle(n: number, ms: number, held = false) {
  const calm = useCalm();
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (calm || held) return;
    const id = setInterval(() => setAt((x) => (x + 1) % n), ms);
    return () => clearInterval(id);
  }, [calm, held, n, ms]);
  return [at, setAt] as const;
}

/** 1 · Sorted: single log lines on the left light up with the one row they become on the real panel. */
export function TakeSorted() {
  const [held, setHeld] = useState(false);
  const [at, setAt] = useCycle(GROUPS.length, 2800, held);
  const box = rowBox(at);
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="eg1-title">
      <div className={WRAP}>
        <Head id="eg1-title" n="1" eyebrow="Error groups" title="Hundreds of red lines. Four problems." line="Uncoil puts the same error in one row, whatever the ids and numbers say, busiest first." />
        <div className={`${AFTER_HEADLINE} grid items-center gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]`} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>
          <div>
            <p className={`mb-3 text-black/55 ${LABEL}`}>Your log, as it arrives</p>
            <ul className="border-y-2 border-[#090909] font-mono text-[12px] leading-5">
              {RAW.map((r, i) => (
                <li key={i} className={`truncate border-b border-black/10 py-1.5 transition-opacity duration-500 last:border-b-0 ${r.g === at ? "opacity-100" : "opacity-25"}`}>
                  <span className="mr-2 text-[#c43b2e]">✕</span>{r.line}
                </li>
              ))}
            </ul>
            <div className="mt-5 flex flex-wrap gap-2">
              {GROUPS.map((g, i) => (
                <button key={g.tool} type="button" onClick={() => setAt(i)} aria-pressed={i === at}
                  className={`border-2 border-[#090909] px-3 py-2 ${LABEL} ${i === at ? "bg-[#090909] text-[#eceae3]" : "hover:bg-black/5"}`}>{g.tool} · {g.runs}</button>
              ))}
            </div>
          </div>
          <Frame title="Tracing · Error groups">
            <Panel />
            <motion.div aria-hidden="true" className="pointer-events-none absolute inset-x-0 outline-[3px] -outline-offset-[3px] outline-[#f4d44d]"
              initial={false} animate={{ top: `${box.top}%`, height: `${box.height}%` }} transition={{ duration: 0.6, ease: EASE }} />
          </Frame>
        </div>
      </div>
    </section>
  );
}

/** 2 · Case file: pick a group, read what happened, why, and what to try. */
export function TakeCaseFile() {
  const [at, setAt] = useState(1);
  const g = GROUPS[at];
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="eg2-title">
      <div className={WRAP}>
        <Head id="eg2-title" n="2" eyebrow="Error groups" title="Every failure gets a name, a cause and a fix." line="Pick a group from the demo project. Each one is a real row from the Error groups panel." />
        <div className={`${AFTER_HEADLINE} grid gap-8 lg:grid-cols-[18rem_minmax(0,1fr)]`}>
          <ol className="flex flex-col">
            {GROUPS.map((x, i) => (
              <li key={x.tool}>
                <button type="button" onClick={() => setAt(i)} aria-pressed={i === at}
                  className={`flex w-full items-baseline gap-4 border-l-4 py-3 pl-4 text-left transition-colors ${i === at ? "border-[#090909]" : "border-black/15 text-black/45 hover:text-black/75"}`}>
                  <span className="font-pixel text-[2rem] leading-none tracking-[-0.05em] tabular-nums">{x.runs}</span>
                  <span><span className="block text-[15px] font-medium">{x.tool}</span><span className={LABEL}>{x.type}</span></span>
                </button>
              </li>
            ))}
          </ol>
          <div className="border-2 border-[#090909] shadow-[10px_10px_0_0_#090909]">
            <div className="bg-[#090909]"><RowCrop i={at} alt={`${g.tool} ${g.type}, ${g.runs} traces, as the Error groups panel shows it.`} /></div>
            <AnimatePresence mode="wait">
              <motion.dl key={at} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.3, ease: EASE }} className="grid gap-6 p-6 md:grid-cols-2 md:p-8">
                <div><dt className={`text-black/55 ${LABEL}`}>Why it keeps failing</dt><dd className="mt-2 text-lg leading-7">{g.cause}</dd></div>
                <div className="border-2 border-[#090909] bg-[#f4d44d] p-4"><dt className={LABEL}>Suggested fix</dt><dd className="mt-2 text-lg leading-7">{g.fix}</dd></div>
                <p className={`text-black/50 md:col-span-2 ${LABEL}`}>{EXAMPLE}</p>
              </motion.dl>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
}

/** 3 · Three screens: the group row, the step it broke in that run, and the question Suggest a fix asks. */
export function TakeThreeScreens() {
  const g = GROUPS[1];
  const cols = [
    { k: "Grouped", t: "179 runs, one row", body: <RowCrop i={1} alt="lookup_order ValidationError, 179 traces, in the Error groups panel." /> },
    { k: "Found", t: "The step that broke", body: <Image src="/images/product-screens/trace-tree-2.webp" alt="One of those runs in the trace view: lookup_order is red with a ValidationError." width={1263} height={691} sizes="(min-width: 1280px) 400px, 100vw" className="block h-auto w-full" /> },
    { k: "Fixed", t: "Suggest a fix asks", body: <Image src="/images/product-screens/ask-fix-2.webp" alt="The question Suggest a fix sends to Ask AI: what is the likely cause, and what should I change to fix it?" width={1068} height={260} sizes="(min-width: 1280px) 400px, 100vw" className="block h-auto w-full" /> },
  ];
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="eg3-title">
      <div className={WRAP}>
        <Head id="eg3-title" n="3" eyebrow="Error groups" title="From a pile of errors to the line to change." line="One group from the demo project, followed from the list to the fix." />
        <ol className={`${AFTER_HEADLINE} grid items-start gap-8 lg:grid-cols-3 lg:gap-6`}>
          {cols.map((c, i) => (
            <motion.li key={c.k} className="relative" initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ delay: i * 0.25, duration: 0.5, ease: EASE }}>
              <p className={`mb-2 ${LABEL}`}>{i + 1} · {c.k}</p>
              <p className={`mb-4 ${H3}`}>{c.t}</p>
              <Frame title={i === 2 ? "Ask AI" : i === 1 ? "Trace view" : "Error groups"}>{c.body}</Frame>
              {i < 2 ? <ArrowRight aria-hidden="true" className="absolute -right-5 top-28 hidden size-5 lg:block" /> : null}
            </motion.li>
          ))}
        </ol>
        <motion.div className="mt-10 grid gap-6 border-2 border-[#090909] bg-[#f4d44d] p-6 md:grid-cols-[12rem_1fr] md:p-8" initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }} transition={{ delay: 0.8, duration: 0.5 }}>
          <p className={LABEL}>The answer</p>
          <div><p className="text-xl leading-8">{g.cause} {g.fix}</p><p className={`mt-3 text-black/60 ${LABEL}`}>{EXAMPLE}</p></div>
        </motion.div>
      </div>
    </section>
  );
}

/** 4 · Fix list: groups as a ranked to-do list; resolving one moves it down and says it will flag a comeback. */
export function TakeFixList() {
  const [done, setDone] = useState<number[]>([]);
  const order = [...GROUPS.keys()].sort((a, b) => Number(done.includes(a)) - Number(done.includes(b)));
  const max = GROUPS[0].runs;
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="eg4-title">
      <div className={WRAP}>
        <Head id="eg4-title" n="4" eyebrow="Error groups" title="Your fix list, busiest first." line="Each group says what keeps breaking and what to try. Resolve one, and Uncoil tags it if it comes back." />
        <div className={`${AFTER_HEADLINE} grid items-start gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]`}>
          <ul className="border-t-2 border-[#090909]">
            {order.map((i, rank) => {
              const g = GROUPS[i];
              const off = done.includes(i);
              return (
                <motion.li layout key={g.tool} transition={{ duration: 0.5, ease: EASE }} className={`grid grid-cols-[2.5rem_minmax(0,1fr)_auto] gap-x-4 gap-y-2 border-b-2 border-[#090909] py-5 ${off ? "text-black/40" : ""}`}>
                  <span className="font-pixel text-[2rem] leading-none tabular-nums">{rank + 1}</span>
                  <div>
                    <p className="text-lg font-medium">{g.tool} <span className={`ml-1 text-black/55 ${LABEL}`}>{g.type}</span></p>
                    <p className="mt-1 text-[15px] leading-6">{off ? "Resolved. If it errors again, it comes back tagged." : g.fix}</p>
                    <div className="mt-3 h-2 bg-black/10"><div className={`h-full ${i === 0 && !off ? "bg-[#f4d44d] outline-2 outline-[#090909]" : "bg-[#090909]/70"}`} style={{ width: `${(g.runs / max) * 100}%` }} /></div>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <span className={`tabular-nums ${LABEL}`}>{g.runs} runs</span>
                    <button type="button" onClick={() => setDone((d) => (off ? d.filter((x) => x !== i) : [...d, i]))}
                      className={`min-h-9 border-2 border-[#090909] px-3 ${LABEL} hover:bg-[#090909] hover:text-[#eceae3]`}>{off ? "Undo" : "Resolve"}</button>
                  </div>
                </motion.li>
              );
            })}
          </ul>
          <div className="lg:sticky lg:top-24">
            <Frame title="The same list in Uncoil"><Panel sizes="(min-width: 1280px) 520px, 100vw" /></Frame>
            <p className={`mt-6 text-black/55 ${LABEL}`}>{EXAMPLE}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

/** 5 · Press the button: a pointer clicks Suggest a fix on the real panel, and the answer appears beside it. */
export function TakeButton() {
  const calm = useCalm();
  const [step, setPhase] = useState(0);
  const phase = calm ? 3 : step;
  useEffect(() => {
    if (calm) return;
    if (phase >= 3) { const t = setTimeout(() => setPhase(0), 6000); return () => clearTimeout(t); }
    const t = setTimeout(() => setPhase((p) => p + 1), [1200, 700, 900][phase]);
    return () => clearTimeout(t);
  }, [phase, calm]);
  const g = GROUPS[1];
  const row = rowBox(1);
  const btn = { x: 12.8, y: row.top + row.height * 0.8 };
  const text = `${g.cause} ${g.fix}`;
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="eg5-title">
      <div className={WRAP}>
        <Head id="eg5-title" n="5" eyebrow="Error groups" title="One button between the error and the fix." line="Every group has Suggest a fix. It opens a failing run and asks what to change." />
        <div className={`${AFTER_HEADLINE} grid items-start gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]`}>
          <Frame title="Tracing · Error groups">
            <Panel />
            {!calm ? (
              <motion.span aria-hidden="true" className="pointer-events-none absolute" initial={false}
                animate={{ left: phase === 0 ? "60%" : `${btn.x}%`, top: phase === 0 ? "90%" : `${btn.y}%`, scale: phase === 2 ? 0.85 : 1 }} transition={{ duration: phase === 1 ? 0.7 : 0.2, ease: EASE }}>
                <MousePointer2 className="size-7 fill-[#eceae3] text-[#090909]" />
              </motion.span>
            ) : null}
          </Frame>
          <div className="flex flex-col gap-5">
            <p className={`text-black/55 ${LABEL}`}>Suggest a fix · lookup_order</p>
            <div className={`border-2 border-[#090909] bg-[#090909] transition-opacity duration-500 ${phase >= 2 ? "opacity-100" : "opacity-20"}`}>
              <Image src="/images/product-screens/ask-fix-2.webp" alt="The question Suggest a fix sends to Ask AI about the lookup_order group." width={1068} height={260} sizes="(min-width: 1280px) 480px, 100vw" className="block h-auto w-full" />
            </div>
            <div className={`border-2 border-[#090909] bg-[#f4d44d] p-5 shadow-[6px_6px_0_0_#090909] transition-opacity duration-500 ${phase >= 3 ? "opacity-100" : "opacity-0"}`} aria-live="polite">
              <p className={LABEL}>Ask AI</p>
              <p className="mt-2 text-lg leading-7">{phase >= 3 ? text : ""}</p>
            </div>
            <p className={`text-black/50 ${LABEL}`}>{EXAMPLE}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

export const TAKES = [TakeSorted, TakeCaseFile, TakeThreeScreens, TakeFixList, TakeButton] as const;
