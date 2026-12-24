"use client";

import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ArrowDown, ArrowRight, RotateCw } from "lucide-react";
import { UncoilMark } from "@/components/brand/uncoil-mark";
import { PAPER } from "@/components/marketing/home/hero";
import { GRAIN } from "@/components/marketing/home/paper";
import { EASE, primary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { classifyRegionProbe, getAvailableRegions, type RegionProbeState, type UncoilRegion } from "@/lib/regions";
import { BROWSER_LIMIT_SECONDS, PROBE_CHECKS, readProbeChecks, type CheckKey, type CheckResult } from "./status-data";

export const INCIDENT_MAIL = "mailto:hello@uncoil.dev?subject=Service%20incident";

type Probe = { state: "checking" | RegionProbeState; ms?: number; at?: string; checks: Partial<Record<CheckKey, CheckResult>> };

const VERDICT = { checking: "Checking", operational: "Responding", degraded: "Degraded", unavailable: "Not responding" } as const;
const SAYS = {
  checking: "Asking the region from your browser now.",
  operational: "App data, trace queries and the cache passed.",
  degraded: "It answered, but app data, trace queries or the cache failed. A late background job shows as Failed in its own row.",
  unavailable: `No valid answer within ${BROWSER_LIMIT_SECONDS} seconds.`,
} as const;

/** Ask one region's health route from the visitor's browser, the same call a person could make by hand. */
function useProbe(region: UncoilRegion) {
  const [probe, setProbe] = useState<Probe>({ state: "checking", checks: {} });
  const [run, setRun] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let gone = false;
    const started = performance.now();
    const timeout = window.setTimeout(() => controller.abort(), BROWSER_LIMIT_SECONDS * 1000);
    const at = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    fetch(`${region.origin}/api/health/region`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body: unknown = await response.json().catch(() => null);
        const state = classifyRegionProbe(region.id, response.ok, body);
        if (!gone) setProbe({ state, ms: Math.round(performance.now() - started), at: at(), checks: state === "unavailable" ? {} : readProbeChecks(body) });
      })
      .catch(() => { if (!gone) setProbe({ state: "unavailable", at: at(), checks: {} }); })
      .finally(() => window.clearTimeout(timeout));
    return () => { gone = true; window.clearTimeout(timeout); controller.abort(); };
  }, [region, run]);
  const again = useCallback(() => { setProbe({ state: "checking", checks: {} }); setRun((n) => n + 1); }, []);
  return { probe, again };
}

/** One check's line on the board: its name, what it touches, and what the region said about it. */
function CheckRow({ name, body, live, result, i, calm }: { name: string; body: string; live: boolean; result?: CheckResult; i: number; calm: boolean }) {
  const word = !result ? "No answer" : result.ok ? (live ? "Passed" : "Set") : "Failed";
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-t-2 border-[#eceae3]/12 py-3.5 first:border-t-0 md:py-4">
      <div className="min-w-0">
        <p className="font-pixel text-[1.45rem] leading-none tracking-[-0.05em] md:text-[1.7rem]">{name}</p>
        <p className="mt-1.5 truncate font-mono text-[11px] text-[#eceae3]/50">{body}</p>
      </div>
      <motion.p
        key={word + (result?.ms ?? "")}
        initial={calm ? false : { opacity: 0, x: 8 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.4, delay: calm ? 0 : 0.12 * i, ease: EASE }}
        className="flex items-center gap-2.5 font-mono text-[12px] uppercase tracking-[0.12em]"
      >
        <span aria-hidden="true" className={`size-2.5 ${result?.ok ? "bg-[#f4d44d]" : "border-2 border-[#eceae3]/60"}`} />
        {word}
        {result?.ms != null && <span className="text-[#eceae3]/50">{result.ms} ms</span>}
      </motion.p>
    </li>
  );
}

/** The live board for one region: the verdict big on the left, every check behind it on the right. */
function Board({ region }: { region: UncoilRegion }) {
  const calm = useCalm();
  const { probe, again } = useProbe(region);
  const done = probe.state !== "checking";
  return (
    <div className="border-2 border-[#090909] bg-[#0c0c0b] text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] md:shadow-[14px_14px_0_0_#f4d44d]">
      <div className="flex min-h-12 items-center justify-between gap-3 border-b-2 border-[#eceae3]/15 pl-4 pr-2">
        <span className="flex min-w-0 items-center gap-3 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/60">
          <UncoilMark className="h-3 shrink-0" />
          <span className="truncate normal-case tracking-normal">{region.hostname}/api/health/region</span>
        </span>
        <button
          type="button"
          onClick={again}
          disabled={!done}
          className="inline-flex min-h-10 shrink-0 items-center gap-2 px-3 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/75 transition-colors hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d] disabled:opacity-40"
        >
          <RotateCw aria-hidden="true" className={`size-3.5 ${done || calm ? "" : "animate-spin"}`} /> Check again
        </button>
      </div>
      <div className="flex flex-col gap-5 border-b-2 border-[#eceae3]/15 p-5 md:p-7">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/55">{region.shortName} cloud · {region.location}</p>
          <p role="status" aria-live="polite" className="mt-3 font-pixel text-[clamp(2.6rem,4.6vw,4.25rem)] leading-[0.9] tracking-[-0.07em] whitespace-nowrap">
            {VERDICT[probe.state]}
            <span className={probe.state === "operational" ? "text-[#f4d44d]" : "text-[#eceae3]/40"}>.</span>
          </p>
          <p className="mt-3 text-[15px] leading-6 text-[#eceae3]/70">{SAYS[probe.state]}</p>
        </div>
        <dl className="grid max-w-sm grid-cols-2 gap-6 border-t-2 border-[#eceae3]/12 pt-4 font-mono text-[11px] uppercase tracking-[0.12em]">
          <div><dt className="text-[#eceae3]/45">Round trip</dt><dd className="mt-1.5 text-[15px] normal-case tracking-normal">{probe.ms != null ? `${probe.ms} ms` : "—"}</dd></div>
          <div><dt className="text-[#eceae3]/45">Checked</dt><dd className="mt-1.5 text-[15px] normal-case tracking-normal">{probe.at ?? "now"}</dd></div>
        </dl>
      </div>
      <ul className="px-5 py-1 md:px-7 md:py-2" aria-label={`Checks behind the ${region.shortName} region`}>
        {PROBE_CHECKS.map((c, i) => (
          <CheckRow key={c.key} i={i} calm={calm} name={c.name} body={`${c.kind === "Live check" ? "Live call" : "Configuration only"} · ${"label" in c ? c.label : c.key}`} live={c.kind === "Live check"} result={done ? probe.checks[c.key] : undefined} />
        ))}
      </ul>
    </div>
  );
}

/** Quiet drafting marks for the hero: a ruler along the top, the column guides, and a beacon of rings low left. */
function Marks() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 hidden md:block">
      <svg className="absolute left-0 top-0 h-3 w-full" preserveAspectRatio="none">
        <defs>
          <pattern id="status-ruler" width="24" height="12" patternUnits="userSpaceOnUse">
            <path d="M0.5 0 V12 M12.5 0 V5" stroke="rgba(9,9,9,0.28)" />
          </pattern>
        </defs>
        <rect width="100%" height="12" fill="url(#status-ruler)" />
      </svg>
      <span className="absolute inset-x-0 top-3 h-px bg-[#090909]/25" />
      <div className="absolute left-1/2 top-0 h-full w-full max-w-[1362px] -translate-x-1/2 border-x border-[#090909]/[0.09]" />
      <svg className="absolute bottom-6 left-[2%] w-[220px]" viewBox="0 0 120 120" fill="none" stroke="rgba(9,9,9,0.16)" strokeWidth="0.5">
        {[14, 28, 42, 56].map((r, i) => <circle key={r} cx="60" cy="60" r={r} strokeDasharray={i % 2 ? "2 2" : undefined} />)}
        <rect x="57" y="57" width="6" height="6" fill="rgba(9,9,9,0.14)" stroke="none" />
        <path d="M0 60 H120 M60 0 V120" strokeDasharray="1 3" />
      </svg>
    </div>
  );
}

/** The top of the status page: the question, and the live answer from the visitor's own browser as the picture. */
export function StatusHero() {
  const calm = useCalm();
  const fade = (d: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: calm ? { duration: 0 } : { duration: 0.9, delay: d, ease: EASE } });
  const regions = getAvailableRegions();
  return (
    <section className="relative isolate overflow-hidden text-[#090909]" style={PAPER} aria-labelledby="status-title">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <Marks />
      <div className="relative mx-auto grid w-full max-w-[1360px] grid-cols-1 gap-12 px-5 pb-16 pt-14 md:px-10 md:pb-20 md:pt-16 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center lg:gap-14">
        <div>
          <motion.h1 {...fade(0.05)} id="status-title" className="max-w-[11ch] font-pixel text-[clamp(3rem,6.2vw,6.25rem)] normal-case leading-[0.88] tracking-[-0.07em]">
            Is Uncoil up right now<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">?</span>
          </motion.h1>
          <motion.p {...fade(0.18)} className="mt-6 max-w-[30rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
            Your browser just asked our cloud. The board is its answer, checked live, not a number we typed in.
          </motion.p>
          <motion.div {...fade(0.28)} className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
            <a href={INCIDENT_MAIL} className={`w-full sm:w-auto ${primary("cream")}`}>
              Report a problem <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </a>
            <a href="#what-we-check" className="inline-flex min-h-11 items-center gap-2 px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]/75 underline decoration-[#090909]/30 underline-offset-4 transition-colors hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-[#090909]">
              What a check covers <ArrowDown className="size-3.5" aria-hidden="true" />
            </a>
          </motion.div>
        </div>
        <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={calm ? { duration: 0 } : { duration: 1.1, delay: 0.35, ease: EASE }} className="grid min-w-0 grid-cols-1 gap-10">
          {regions.map((region) => <Board key={region.id} region={region} />)}
          <p className="-mt-4 font-mono text-[11px] uppercase leading-5 tracking-[0.14em] text-[#090909]/60">
            {regions.length === 1 ? `One region today: ${regions[0].name} (${regions[0].location}).` : `${regions.length} regions, each asked on its own.`} Press check again for a fresh answer.
          </p>
        </motion.div>
      </div>
    </section>
  );
}
