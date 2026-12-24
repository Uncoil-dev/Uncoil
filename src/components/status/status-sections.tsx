"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { InkMarks, INK_GRID } from "@/components/marketing/home/paper";
import { BODY, EASE, H2, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { getAvailableRegions } from "@/lib/regions";
import { BROWSER_LIMIT_SECONDS, CHECK_DEADLINE_SECONDS, MANUAL_SURFACES, PROBE_CHECKS, REPORT_FIELDS } from "./status-data";
import { INCIDENT_MAIL } from "./status-hero";

const WRAP = "relative mx-auto w-full max-w-[1280px]";
const DAYS = 90;

/** Lights a stage once, in order, the first time the diagram scrolls into view, then holds. */
function useStage(calm: boolean) {
  return (i: number) =>
    calm
      ? {}
      : {
          initial: { opacity: 0.25, borderColor: "rgba(236,234,227,0.2)" },
          whileInView: { opacity: 1, borderColor: "rgba(236,234,227,0.9)" },
          viewport: { once: true, amount: 0.4 },
          transition: { duration: 0.5, delay: 0.35 * i, ease: EASE },
        };
}

/** The arrow between two stages: across on wide screens, down when the stages stack. */
function Arrow() {
  return (
    <span aria-hidden="true" className="flex items-center justify-center py-1 text-[#eceae3]/50 lg:px-1 lg:py-0">
      <svg viewBox="0 0 40 12" className="w-8 rotate-90 lg:w-10 lg:rotate-0">
        <path d="M2 6 H34 M28 1 L35 6 L28 11" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </span>
  );
}

/** What "responding" means: one call, the four checks behind it, and the rule that turns them into one word. */
export function ProbePath() {
  const calm = useCalm();
  const stage = useStage(calm);
  const region = getAvailableRegions()[0];
  const box = "border-2 p-5 md:p-6";
  return (
    <section id="what-we-check" className="relative scroll-mt-16 bg-[#090909] px-5 py-14 text-[#eceae3] md:px-10 md:py-20" aria-labelledby="what-we-check-title">
      <DarkField />
      <div className={WRAP}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
          <h2 id="what-we-check-title" className={H2}>What &ldquo;up&rdquo; means here.</h2>
          <p className={`max-w-[40ch] text-[#eceae3]/75 ${BODY}`}>One call from your browser, four checks behind it, one answer. A reply from the wrong region never counts.</p>
        </div>

        <ol className="mt-10 grid items-stretch lg:mt-14 lg:grid-cols-[minmax(0,3fr)_auto_minmax(0,4fr)_auto_minmax(0,3fr)]">
          <motion.li {...stage(0)} className={`${box} flex flex-col border-[#eceae3]/90`}>
            <p className={`${LABEL} text-[#eceae3]/55`}>1 · Your browser asks</p>
            <p className="mt-4 font-pixel text-[clamp(1.6rem,2.4vw,2.2rem)] leading-[0.95] tracking-[-0.05em]">One call</p>
            <p className="mt-3 break-all font-mono text-[12px] leading-5 text-[#eceae3]/70">GET {region.hostname}/api/health/region</p>
            <p className="mt-auto pt-6 text-[15px] leading-6 text-[#eceae3]/70">It runs from your browser, not from our servers, so the answer is what your own network sees. It gives up after {BROWSER_LIMIT_SECONDS} seconds.</p>
          </motion.li>
          <li aria-hidden="true" className="contents"><Arrow /></li>
          <motion.li {...stage(1)} className={`${box} border-[#eceae3]/90`}>
            <p className={`${LABEL} text-[#eceae3]/55`}>2 · The region checks</p>
            <ul className="mt-3">
              {PROBE_CHECKS.map((c) => (
                <li key={c.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-t-2 border-[#eceae3]/12 py-2.5 first:border-t-0">
                  <span>
                    <span className="block font-pixel text-[1.3rem] leading-none tracking-[-0.05em]">{c.name}</span>
                    <span className="mt-1 block text-[13px] leading-5 text-[#eceae3]/60">{c.body}</span>
                  </span>
                  <span className={`self-start whitespace-nowrap pt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] ${c.kind === "Live check" ? "text-[#f4d44d]" : "text-[#eceae3]/55"}`}>
                    {c.kind === "Live check" ? `Live · ${CHECK_DEADLINE_SECONDS} s` : "Config only"}
                  </span>
                </li>
              ))}
            </ul>
          </motion.li>
          <li aria-hidden="true" className="contents"><Arrow /></li>
          <motion.li {...stage(2)} className={`${box} flex flex-col border-[#eceae3]/90`}>
            <p className={`${LABEL} text-[#eceae3]/55`}>3 · One word back</p>
            <dl className="mt-4 grid gap-4">
              {[
                ["Responding", "All four pass, from the right region."],
                ["Degraded", "It answered, but app data, trace queries or the cache failed."],
                ["Not responding", `No valid answer in ${BROWSER_LIMIT_SECONDS} seconds.`],
              ].map(([word, rule], i) => (
                <div key={word}>
                  <dt className="flex items-center gap-2.5 font-pixel text-[1.3rem] leading-none tracking-[-0.05em]">
                    <span aria-hidden="true" className={`size-2.5 ${i === 0 ? "bg-[#f4d44d]" : "border-2 border-[#eceae3]/60"}`} />
                    {word}
                  </dt>
                  <dd className="mt-1.5 text-[14px] leading-5 text-[#eceae3]/65">{rule}</dd>
                </div>
              ))}
            </dl>
          </motion.li>
        </ol>
      </div>
    </section>
  );
}

/** Has it been reliable: no history is recorded yet, so the page says so, and names what is watched by hand. */
export function History() {
  const calm = useCalm();
  return (
    <section className="px-5 py-14 md:px-10 md:py-20" aria-labelledby="history-title">
      <div className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16`}>
        <div>
          <h2 id="history-title" className={H2}>No uptime chart yet.</h2>
          <p className={`mt-6 max-w-[38ch] text-[#090909]/75 ${BODY}`}>
            Outside monitors aren&apos;t connected yet, so there is no history to show, and we won&apos;t draw one. Until then, these parts are checked by hand.
          </p>
        </div>
        <div className="border-2 border-[#090909] bg-[#f3f1ea]">
          <div className="border-b-2 border-[#090909] p-5 md:p-6">
            <div className="flex items-baseline justify-between gap-4">
              <p className={LABEL}>Last {DAYS} days</p>
              <p className={`${LABEL} text-[#090909]/55`}>Not recorded yet</p>
            </div>
            {/* Ninety empty days: the shape a history will take, left hollow until it is real. */}
            <div aria-hidden="true" className="relative mt-4 overflow-hidden">
              <div className="grid h-10 gap-[2px]" style={{ gridTemplateColumns: `repeat(${DAYS}, minmax(0, 1fr))` }}>
                {Array.from({ length: DAYS }, (_, i) => <span key={i} className="border border-dashed border-[#090909]/25" />)}
              </div>
              {!calm && (
                <motion.span
                  className="absolute inset-0 bg-[#f3f1ea]"
                  initial={{ x: "0%" }}
                  whileInView={{ x: "101%" }}
                  viewport={{ once: true, amount: 0.6 }}
                  transition={{ duration: 1.2, ease: EASE }}
                />
              )}
            </div>
          </div>
          <table className="w-full text-left">
            <caption className="sr-only">Parts of Uncoil watched by hand until monitors are connected</caption>
            <thead>
              <tr className={`${LABEL} text-[#090909]/55`}>
                <th scope="col" className="px-5 pb-2 pt-5 font-normal md:px-6">Part</th>
                <th scope="col" className="hidden px-5 pb-2 pt-5 font-normal sm:table-cell md:px-6">Area</th>
                <th scope="col" className="px-5 pb-2 pt-5 text-right font-normal md:px-6">Watched</th>
              </tr>
            </thead>
            <tbody>
              {MANUAL_SURFACES.map((s) => (
                <tr key={s.name} className="border-t-2 border-[#090909]/12">
                  <th scope="row" className="px-5 py-4 font-pixel text-[1.35rem] font-normal leading-[1] tracking-[-0.05em] md:px-6 md:text-[1.6rem]">{s.name}</th>
                  <td className="hidden px-5 py-4 font-mono text-[12px] text-[#090909]/65 sm:table-cell md:px-6">{s.owner}</td>
                  <td className="whitespace-nowrap px-5 py-4 text-right font-mono text-[12px] uppercase tracking-[0.12em] md:px-6">By hand</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

/** The close: how to tell us something is wrong, shown as the email itself. */
export function ReportClosing() {
  const calm = useCalm();
  return (
    <section className="relative isolate px-5 py-16 text-[#eceae3] md:px-10 md:py-24" style={INK_GRID} aria-labelledby="report-title">
      <InkMarks marks="report" />
      <DarkField edges="top" />
      <div className={`${WRAP} grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-16`}>
        <div>
          <h2 id="report-title" className={H2}>See a problem before we do?</h2>
          <p className={`mt-6 max-w-[34ch] text-[#eceae3]/75 ${BODY}`}>Email three lines. A person reads it and writes back, not a form.</p>
          <div className="mt-8 flex flex-col gap-4 sm:flex-row">
            <a href={INCIDENT_MAIL} className={primary("ink")}>
              Email us <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </a>
            <Link href="/security" className={secondary("ink")}>How we handle incidents</Link>
          </div>
        </div>
        <motion.div
          initial={calm ? false : { opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.4 }}
          transition={{ duration: 0.7, ease: EASE }}
          className="border-2 border-[#090909] bg-[#eceae3] text-[#090909] shadow-[10px_10px_0_0_#f4d44d]"
        >
          <div className="flex min-h-11 items-center justify-between border-b-2 border-[#090909] px-5">
            <span className={LABEL}>New message</span>
            <span className={`${LABEL} text-[#090909]/55`}>Draft</span>
          </div>
          <dl className="px-5">
            <div className="flex gap-4 border-b-2 border-[#090909]/15 py-3.5">
              <dt className={`w-20 shrink-0 ${LABEL} pt-1 text-[#090909]/55`}>To</dt>
              <dd className="break-all font-mono text-sm">hello@uncoil.dev</dd>
            </div>
            {REPORT_FIELDS.map((f, i) => (
              <motion.div
                key={f.label}
                initial={calm ? false : { opacity: 0 }}
                whileInView={{ opacity: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4, delay: calm ? 0 : 0.5 + 0.3 * i, ease: EASE }}
                className="flex gap-4 border-b-2 border-[#090909]/15 py-3.5 last:border-b-0"
              >
                <dt className={`w-20 shrink-0 ${LABEL} pt-1 text-[#090909]/55`}>{f.label}</dt>
                <dd className="text-[15px] leading-6">{f.value}</dd>
              </motion.div>
            ))}
          </dl>
        </motion.div>
      </div>
    </section>
  );
}
