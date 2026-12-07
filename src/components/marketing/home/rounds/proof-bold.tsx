"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { animate, motion, MotionConfig, useInView, useMotionValue, useScroll, useTransform } from "framer-motion";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { plans } from "@/lib/pricing-plans";
import { DissolveCanvas, textPoints } from "../dissolve-canvas";
import { rasterPoints } from "../dissolve";
import { TOOL_LINKS } from "../links";
import { segment } from "../math";
import { AGENTS, SETUP_STEPS } from "../prompt";
import { BODY, H2, HERO, LABEL, primary, secondary, WRAP } from "../ui";
import { useCalm } from "../use-calm";
import { REPO_URL, type RepoProof } from "./repo-proof";

// Five bold takes on the proof that sits right under the hero. Each is built around one moving
// idea. Every number is read from GitHub or the pricing plans, every name from the setup docs.

const SIGN_UP = appHref("/sign-up");
const FREE = plans.find((p) => p.id === "free");
const fmt = (n: number) => n.toLocaleString("en-US");

/** The off-white ground: a faint grid with one hatched block, so the page has a texture. */
function Ground({ children, label, hatch = "right" }: { children: React.ReactNode; label: string; hatch?: "left" | "right" }) {
  return (
    <section aria-label={label} className="relative overflow-hidden bg-[#e6e4dc] px-5 py-20 text-[#090909] md:px-10 md:py-28 [background-image:linear-gradient(rgba(9,9,9,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(9,9,9,0.05)_1px,transparent_1px)] [background-size:24px_24px]">
      <div aria-hidden="true" className={`pointer-events-none absolute top-0 h-[70%] w-[22%] [background-image:repeating-linear-gradient(135deg,rgba(9,9,9,0.07)_0_1px,transparent_1px_7px)] ${hatch === "right" ? "right-[8%] [clip-path:polygon(0_0,100%_0,100%_100%,40%_70%,0_70%)]" : "left-[6%] [clip-path:polygon(0_0,100%_0,100%_70%,60%_70%,0_100%)]"}`} />
      <div className="relative">{children}</div>
    </section>
  );
}

function useTicker(on: boolean, ms: number, count: number) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setI((n) => (n + 1) % count), ms);
    return () => clearInterval(id);
  }, [on, ms, count]);
  return i;
}

/* 1 · Odometer: the version number rolls through every real release, a bar per release fills. */
function Odometer({ proof }: { proof: RepoProof }) {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-20% 0px" });
  const list = [...proof.allReleases].reverse();
  const last = list.length - 1;
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (!seen || calm || last < 1) return;
    let n = 0;
    const id = setInterval(() => {
      n += 1;
      setAt(n);
      if (n >= last) clearInterval(id);
    }, 2600 / last);
    return () => clearInterval(id);
  }, [seen, calm, last]);
  if (!list.length) return null;
  const shown = calm ? last : at;
  const r = list[shown];
  const most = Math.max(1, ...list.map((x) => x.changes));
  return (
    <div ref={ref} className={`${WRAP} grid gap-12 lg:grid-cols-[1.15fr_1fr] lg:items-end`}>
      <div>
        <p className={`${LABEL} text-black/60`}>Latest release, on GitHub</p>
        <p className={`mt-4 tabular-nums ${HERO}`} aria-label={`Latest release ${list[last].tag}`}>{r.tag}</p>
        <p className={`mt-6 max-w-xl ${BODY}`}>
          {list.length} releases since {list[0].date}. Every change is public and MIT licensed. Free to start, no card.
        </p>
        <div className="mt-8 flex flex-wrap gap-4">
          <Link href={SIGN_UP} className={primary("cream")}>Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" /></Link>
          <a href={`${REPO_URL}/releases`} className={secondary("cream")}>Read the releases <ArrowUpRight className="size-4" aria-hidden="true" /></a>
        </div>
      </div>
      <figure aria-hidden="true">
        <div className="flex h-64 items-end gap-[3px] border-b-2 border-[#090909]">
          {list.map((x, i) => (
            <span key={x.tag} className={`flex-1 transition-[height,background-color] duration-300 ${i === shown ? "bg-[#f4d44d] outline-2 outline-[#090909]" : i < shown ? "bg-[#090909]" : "bg-[#090909]/10"}`} style={{ height: `${Math.max(4, (x.changes / most) * 100)}%` }} />
          ))}
        </div>
        <figcaption className={`mt-3 flex justify-between ${LABEL} text-black/60`}>
          <span>{r.date} · {r.changes} changes</span>
          <span>Pull requests per release</span>
        </figcaption>
      </figure>
    </div>
  );
}

/* 2 · Paste one prompt: the agent's name dissolves into the next while the prompt types itself. */
const AW = 520;
const AH = 92;
function PromptToTrace() {
  const calm = useCalm();
  const [idx, setIdx] = useState(0);
  const progress = useMotionValue(0);
  const build = useCallback((family: string) => ({ from: textPoints(AGENTS[idx], AW, AH, family, 78), to: textPoints(AGENTS[(idx + 1) % AGENTS.length], AW, AH, family, 78) }), [idx]);
  useEffect(() => {
    if (calm) return;
    progress.set(0);
    const c = animate(progress, 1, { delay: 2.4, duration: 1.5, ease: "linear", onComplete: () => setIdx((n) => (n + 1) % AGENTS.length) });
    return () => c.stop();
  }, [idx, calm, progress]);
  const box = useRef<HTMLDivElement>(null);
  const seen = useInView(box, { once: true, margin: "-15% 0px" });
  const full = SETUP_STEPS.map((s, i) => `${i + 1}. ${s.replace(/`/g, "")}`).join("\n");
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!seen || calm) return;
    const id = setInterval(() => setN((v) => Math.min(full.length, v + 3)), 16);
    return () => clearInterval(id);
  }, [seen, calm, full]);
  const typed = calm ? full : full.slice(0, n);
  const done = typed.length === full.length;
  return (
    <div className={`${WRAP} grid gap-12 lg:grid-cols-[1fr_1.05fr] lg:items-center`}>
      <div>
        <p className={H2}>Paste one prompt into</p>
        <div className="mt-2 max-w-[640px]">
          <DissolveCanvas width={AW} height={AH} build={build} progress={progress} label="Claude Code, Cursor or Codex" />
        </div>
        <p className={`mt-6 max-w-lg text-black/75 ${BODY}`}>It installs the SDK, signs you in and sends a first trace. You approve one sign-in in the browser.</p>
        <Link href="/docs/agent-setup" className={`mt-6 inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 ${LABEL}`}>How the setup prompt works <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
      </div>
      <div ref={box} className="border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[12px_12px_0_0_#090909]">
        <p className={`flex justify-between border-b-2 border-[#eceae3]/15 px-5 py-3 ${LABEL} text-[#eceae3]/60`}><span>{AGENTS[idx]}</span><span>Setup prompt</span></p>
        <pre className="min-h-[13.5rem] whitespace-pre-wrap px-5 py-4 font-mono text-[13px] leading-6 text-[#eceae3]/90" aria-label={full}>
          <span aria-hidden="true">{typed}{!done && <span className="ml-0.5 inline-block h-4 w-2 translate-y-0.5 bg-[#f4d44d]" />}</span>
        </pre>
        <motion.div initial={false} animate={{ clipPath: done ? "inset(0 0 0 0)" : "inset(0 0 100% 0)" }} transition={{ duration: 0.9, ease: [0.23, 1, 0.32, 1] }} className="border-t-2 border-[#eceae3]/15">
          <Image src="/images/product-screens/trace-tree-2.webp" alt="The first trace, as a tree of steps." width={1263} height={691} sizes="(min-width: 1280px) 620px, 100vw" className="block h-auto w-full" />
        </motion.div>
        <p className={`px-5 py-3 ${LABEL} text-[#eceae3]/55`}>{done ? "First trace arrived · example data" : "Waiting for the first trace"}</p>
      </div>
    </div>
  );
}

/* 3 · Every call lands here: a packet runs from each provider's name into one real trace. */
const LANES = ["OpenAI", "Anthropic", "LangGraph", "Vercel AI SDK", "OpenTelemetry"] as const;
function Lanes() {
  const calm = useCalm();
  const at = useTicker(!calm, 1700, LANES.length);
  return (
    <div className={WRAP}>
      <p className={`max-w-[20ch] ${H2}`}>Whatever you call, it lands in one trace.</p>
      <div className="mt-12 grid items-center gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-0">
        <ul className="relative flex flex-col gap-3">
          {LANES.map((name, i) => (
            <li key={name} className="relative flex items-center">
              <Link href={TOOL_LINKS[name]} className={`relative z-10 bg-[#e6e4dc] pr-4 font-pixel text-[clamp(1.9rem,3.6vw,3.4rem)] leading-none tracking-[-0.06em] transition-colors duration-300 ${i === at ? "text-[#090909]" : "text-black/25 hover:text-black/60"}`}>{name}</Link>
              <span aria-hidden="true" className={`hidden h-[2px] flex-1 lg:block ${i === at ? "bg-[#090909]" : "bg-[#090909]/10"}`} />
              {i === at && !calm && (
                <motion.span key={`p-${at}`} aria-hidden="true" className="absolute top-1/2 z-20 hidden size-3 -translate-y-1/2 bg-[#f4d44d] outline-2 outline-[#090909] lg:block" initial={{ left: "45%", opacity: 0 }} animate={{ left: "100%", opacity: [0, 1, 1, 0] }} transition={{ duration: 1.1, ease: "easeIn" }} />
              )}
            </li>
          ))}
        </ul>
        <figure className="relative">
          <motion.div key={`f-${at}`} initial={calm ? false : { boxShadow: "0 0 0 0 #f4d44d" }} animate={{ boxShadow: ["0 0 0 0 #f4d44d", "0 0 0 0 #f4d44d", "0 0 0 6px #f4d44d", "0 0 0 0 #f4d44d"] }} transition={{ duration: 1.6, times: [0, 0.62, 0.72, 1] }} className="border-2 border-[#090909] bg-[#090909]">
            <Image src="/images/product-screens/trace-tree-2.webp" alt="One run as a tree of steps: model calls, tool calls and the step that failed." width={1263} height={691} sizes="(min-width: 1280px) 700px, 100vw" className="block h-auto w-full" />
          </motion.div>
          <figcaption className={`mt-3 ${LABEL} text-black/55`}>One run, every call in order · example data</figcaption>
        </figure>
      </div>
    </div>
  );
}

/* 4 · $0: a pixel bank card breaks apart and its pixels spell "No card." as you scroll. */
const CW = 300;
const CH = 120;
function cardPoints(): { x: number; y: number }[] {
  const c = document.createElement("canvas");
  c.width = CW;
  c.height = CH;
  const ctx = c.getContext("2d");
  if (!ctx) return [];
  const x = 70, y = 10, w = 160, h = 100;
  ctx.fillRect(x, y, w, 6);
  ctx.fillRect(x, y + h - 6, w, 6);
  ctx.fillRect(x, y, 6, h);
  ctx.fillRect(x + w - 6, y, 6, h);
  ctx.fillRect(x, y + 24, w, 14);
  ctx.fillRect(x + 18, y + 54, 30, 22);
  ctx.fillRect(x + 64, y + 78, 70, 6);
  return rasterPoints(ctx.getImageData(0, 0, CW, CH).data, CW, CH);
}
const buildCard = (family: string) => ({ from: cardPoints(), to: textPoints("No card.", CW, CH, family, 64) });
function ZeroCard() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.9", "center 0.4"] });
  const p = useTransform(scrollYProgress, (v) => segment(v, 0.2, 0.9));
  const done = useMotionValue(1);
  return (
    <div ref={ref} className={`${WRAP} grid items-center gap-10 lg:grid-cols-[auto_1fr] lg:gap-16`}>
      <p className="font-pixel text-[clamp(8rem,22vw,20rem)] leading-[0.8] tracking-[-0.08em]" aria-label="Zero dollars to start">$0</p>
      <div>
        <div className="max-w-[460px]">
          <DissolveCanvas width={CW} height={CH} build={buildCard} progress={calm ? done : p} label="No card needed" />
        </div>
        <p className={`mt-6 max-w-lg ${BODY}`}>
          {FREE ? `The Free plan gives you ${FREE.spans} spans a month, ${FREE.projects} projects and ${FREE.retention} of history.` : "Start on the Free plan."} Upgrade only when your agent needs more.
        </p>
        <Link href={SIGN_UP} className={`mt-8 ${primary("cream")}`}>Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" /></Link>
      </div>
    </div>
  );
}

/* 5 · Built in the open: real merged pull request titles stream past behind the count. */
function Column({ items, speed, calm }: { items: string[]; speed: number; calm: boolean }) {
  const run = [...items, ...items];
  return (
    <div className="overflow-hidden">
      <motion.ul className="flex flex-col gap-3" animate={calm ? undefined : { y: ["0%", "-50%"] }} transition={{ duration: speed, ease: "linear", repeat: Infinity }}>
        {run.map((t, i) => (
          <li key={`${t}-${i}`} className="border-l-2 border-[#090909]/20 pl-3 font-mono text-[13px] leading-5 text-black/55">{t}</li>
        ))}
      </motion.ul>
    </div>
  );
}
function OpenWall({ proof }: { proof: RepoProof }) {
  const calm = useCalm();
  const t = proof.titles;
  const thirds = [t.filter((_, i) => i % 3 === 0), t.filter((_, i) => i % 3 === 1), t.filter((_, i) => i % 3 === 2)];
  return (
    <div className={`${WRAP} grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center`}>
      <div>
        {proof.merged !== null && <p className="font-pixel text-[clamp(5rem,12vw,11rem)] leading-[0.82] tracking-[-0.08em] tabular-nums">{fmt(proof.merged)}</p>}
        <p className={`mt-4 max-w-[14ch] ${H2}`}>changes, all in the open.</p>
        <p className={`mt-6 max-w-md text-black/75 ${BODY}`}>
          {proof.mergedWeek !== null ? `${fmt(proof.mergedWeek)} merged in the last 7 days. ` : ""}MIT licensed{proof.stars !== null ? `, ★ ${proof.stars} on GitHub` : ""}. Free to start, no card.
        </p>
        <div className="mt-8 flex flex-wrap gap-4">
          <Link href={SIGN_UP} className={primary("cream")}>Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" /></Link>
          <a href={REPO_URL} className={secondary("cream")}>Read the code <ArrowUpRight className="size-4" aria-hidden="true" /></a>
        </div>
      </div>
      {t.length > 0 && (
        <figure aria-label="Recently merged pull requests" className="h-[30rem] [mask-image:linear-gradient(transparent,black_15%,black_85%,transparent)]">
          <div className="grid h-full grid-cols-1 gap-5 sm:grid-cols-3" aria-hidden="true">
            {thirds.map((c, i) => <Column key={i} items={c} speed={38 + i * 9} calm={calm} />)}
          </div>
        </figure>
      )}
    </div>
  );
}

export const TAKES = [
  { id: 1, name: "Release odometer", label: "Latest release", Take: ({ proof }: { proof: RepoProof }) => <Odometer proof={proof} />, hatch: "right" },
  { id: 2, name: "Paste one prompt", label: "Set up from your coding agent", Take: () => <PromptToTrace />, hatch: "left" },
  { id: 3, name: "Every call lands here", label: "Works with your model provider", Take: () => <Lanes />, hatch: "right" },
  { id: 4, name: "$0, no card", label: "Free to start", Take: () => <ZeroCard />, hatch: "left" },
  { id: 5, name: "Built in the open", label: "Open source", Take: ({ proof }: { proof: RepoProof }) => <OpenWall proof={proof} />, hatch: "right" },
] as const;

/** One take of the proof section, right under the hero. */
export function ProofBold({ v, proof }: { v: number; proof: RepoProof }) {
  const t = TAKES.find((x) => x.id === v) ?? TAKES[0];
  return (
    <MotionConfig reducedMotion="user">
      <Ground label={t.label} hatch={t.hatch}>
        {t.Take({ proof })}
      </Ground>
    </MotionConfig>
  );
}

