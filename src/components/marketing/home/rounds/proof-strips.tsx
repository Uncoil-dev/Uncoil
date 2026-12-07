"use client";

import { useState } from "react";
import Link from "next/link";
import { motion, MotionConfig } from "framer-motion";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { spritePaths } from "../kit";
import { TOOL_LINKS } from "../links";
import { BODY, H3, LABEL, primary, WRAP } from "../ui";
import { useCalm } from "../use-calm";
import { useCell } from "../use-grid";
import { REPO_URL, type RepoProof } from "./repo-proof";

// Five takes on one thin strip right under the hero. Every fact in it is checkable: the coding
// agents are the ones the setup prompt is documented for, the providers are the ones the SDK READMEs
// trace, the licence is the repository's, and stars and releases come from GitHub.

const AGENT_SETUP = "/docs/agent-setup";
const AGENTS = ["Claude Code", "Cursor", "Codex"] as const;
const PROVIDERS = ["OpenAI", "Anthropic", "LangGraph", "Vercel AI SDK", "OpenTelemetry"] as const satisfies readonly (keyof typeof TOOL_LINKS)[];
const SIGN_UP = appHref("/sign-up");

const latest = (p: RepoProof) => p.releases[0];
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Names joined as plain links, "A, B and C". */
function Names({ names, href, joiner = "and" }: { names: readonly string[]; href: (n: string) => string; joiner?: string }) {
  return (
    <>
      {names.map((n, i) => (
        <span key={n}>
          <Link href={href(n)} className="underline decoration-1 underline-offset-[0.18em] hover:decoration-2">{n}</Link>
          {i < names.length - 2 ? ", " : i === names.length - 2 ? ` ${joiner} ` : ""}
        </span>
      ))}
    </>
  );
}
const providerHref = (n: string) => TOOL_LINKS[n as keyof typeof TOOL_LINKS];

/* 1 · Ledger: one ruled row, five cells, the price cell in yellow. */
function Ledger({ proof }: { proof: RepoProof }) {
  const r = latest(proof);
  const cells = [
    { label: "Sets itself up from", value: AGENTS.join(" · "), href: AGENT_SETUP },
    { label: "Records calls from", value: "OpenAI · Anthropic · LangGraph + 3", href: "/integrations" },
    { label: "Open source", value: proof.stars === null ? "MIT on GitHub" : `MIT · ★ ${proof.stars}`, href: REPO_URL },
    ...(r ? [{ label: "Latest release", value: `${r.tag} · ${r.date}`, href: r.url }] : []),
  ];
  return (
    <div className={WRAP}>
      <ul className="grid border-2 border-[#090909] sm:grid-cols-2 lg:grid-cols-[repeat(4,1fr)_auto]">
        {cells.map((c) => (
          <li key={c.label} className="border-b-2 border-[#090909] last:border-b-0 sm:border-r-2 lg:border-b-0">
            <a href={c.href} className="group flex h-full flex-col justify-between gap-5 p-5 transition-colors duration-200 hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#090909]">
              <span className={`flex items-center justify-between ${LABEL} opacity-70`}>{c.label}<ArrowUpRight className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" /></span>
              <span className="font-pixel text-[clamp(1.35rem,1.9vw,1.8rem)] leading-none tracking-[-0.05em]">{c.value}</span>
            </a>
          </li>
        ))}
        <li>
          <a href={SIGN_UP} className="flex h-full flex-col justify-between gap-5 bg-[#f4d44d] p-5 transition-colors hover:bg-[#fff4b5] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#090909] lg:min-w-[15rem]">
            <span className={LABEL}>Price to start</span>
            <span className="flex items-center gap-3 font-pixel text-[clamp(1.6rem,2.3vw,2.2rem)] leading-none tracking-[-0.05em]">Free. No card. <ArrowRight className="size-5" aria-hidden="true" /></span>
          </a>
        </li>
      </ul>
    </div>
  );
}

/* 2 · One sentence: the whole proof read as one plain paragraph, one yellow button. */
function Sentence({ proof }: { proof: RepoProof }) {
  const r = latest(proof);
  return (
    <div className={`${WRAP} grid gap-8 lg:grid-cols-[1fr_auto] lg:items-end`}>
      <p className={`max-w-[34ch] ${H3}`}>
        Paste one prompt into <Names names={AGENTS} href={() => AGENT_SETUP} joiner="or" /> and it sets itself up. It records <Names names={PROVIDERS.slice(0, 3)} href={providerHref} /> calls.{" "}
        The code is <a href={REPO_URL} className="underline decoration-1 underline-offset-[0.18em] hover:decoration-2">MIT on GitHub</a>
        {r ? <>, and <a href={r.url} className="underline decoration-1 underline-offset-[0.18em] hover:decoration-2">{r.tag}</a> shipped {r.date}</> : null}.
      </p>
      <div className="flex flex-col items-start gap-3">
        <Link href={SIGN_UP} className={primary("cream")}>Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" /></Link>
        <span className={`${LABEL} text-black/60`}>No card needed</span>
      </div>
    </div>
  );
}

// 12x12 sprites, all in the text colour: a terminal prompt, a plug, code brackets, a flag, a coin.
const ICONS = {
  agent: ["############", "#..........#", "#.#........#", "#..#.......#", "#...#......#", "#..#.......#", "#.#..####..#", "#..........#", "#..........#", "############", "............", "............"],
  plug: ["...#....#...", "...#....#...", "...#....#...", ".##########.", ".#........#.", ".#........#.", "..#......#..", "...#....#...", "....####....", ".....##.....", ".....##.....", ".....##....."],
  code: ["............", ".......#....", "..#....#.#..", ".#....#...#.", "#.....#....#", ".#...#....#.", "..#..#...#..", ".....#......", "....#.......", "............", "............", "............"],
  flag: ["..#.........", "..#######...", "..########..", "..#######...", "..######....", "..#.........", "..#.........", "..#.........", "..#.........", "..#.........", ".#####......", "............"],
  coin: ["............", "....####....", "..##....##..", ".#...##...#.", ".#..####..#.", ".#..#.....#.", ".#..####..#.", ".#.....#..#.", ".#..####..#.", "..##.##.##..", "....####....", "............"],
} as const;

function Sprite({ rows, size = 1.4 }: { rows: readonly string[]; size?: number }) {
  const cell = useCell() * size * 0.5;
  const { cream } = spritePaths(rows);
  return (
    <svg viewBox="0 0 12 12" width={12 * cell} height={12 * cell} shapeRendering="crispEdges" className="shrink-0" aria-hidden="true">
      <path d={cream} fill="currentColor" />
    </svg>
  );
}

/* 3 · Labelled tiles: each fact has its own pixel picture and its name under it. */
function Tiles({ proof }: { proof: RepoProof }) {
  const r = latest(proof);
  const tiles = [
    { icon: ICONS.agent, name: "Coding agents", value: AGENTS.join(", "), href: AGENT_SETUP },
    { icon: ICONS.plug, name: "Model providers", value: "OpenAI, Anthropic, +3", href: "/integrations" },
    { icon: ICONS.code, name: "Open source", value: proof.stars === null ? "MIT licence" : `MIT, ★ ${proof.stars}`, href: REPO_URL },
    ...(r ? [{ icon: ICONS.flag, name: "Latest release", value: `${r.tag}, ${r.date}`, href: r.url }] : []),
    { icon: ICONS.coin, name: "Price", value: "Free. No card.", href: SIGN_UP, lit: true },
  ];
  return (
    <ul className={`${WRAP} grid grid-cols-2 gap-4 md:grid-cols-5`}>
      {tiles.map((t) => (
        <li key={t.name}>
          <a href={t.href} className={`flex h-full flex-col gap-4 border-2 border-[#090909] p-4 shadow-[5px_5px_0_0_#090909] transition-[transform,box-shadow,background-color,color] duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[8px_8px_0_0_#090909] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] ${"lit" in t ? "bg-[#f4d44d]" : "bg-[#eceae3] hover:bg-[#090909] hover:text-[#eceae3]"}`}>
            <Sprite rows={t.icon} />
            <span className={LABEL}>{t.name}</span>
            <span className="mt-auto font-pixel text-[clamp(1.25rem,1.6vw,1.55rem)] leading-[1.05] tracking-[-0.05em]">{t.value}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/* 4 · Ship log: the real release list in a black panel, beside the three plain facts. */
function ShipLog({ proof }: { proof: RepoProof }) {
  return (
    <div className={`${WRAP} grid gap-10 lg:grid-cols-[1fr_1.15fr] lg:items-center`}>
      <div>
        <p className={`max-w-[16ch] ${H3}`}>Open code. Shipped every day. Free to start.</p>
        <p className={`mt-5 max-w-md text-black/75 ${BODY}`}>
          MIT on GitHub{proof.stars === null ? "" : `, ${plural(proof.stars, "star")} so far`}. Sets itself up from <Names names={AGENTS} href={() => AGENT_SETUP} joiner="or" />.
        </p>
        <div className="mt-7 flex flex-wrap items-center gap-5">
          <Link href={SIGN_UP} className={primary("cream")}>Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" /></Link>
          <span className={`${LABEL} text-black/60`}>No card needed</span>
        </div>
      </div>
      <figure className="border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[10px_10px_0_0_rgba(9,9,9,0.18)]">
        <figcaption className={`flex items-center justify-between border-b-2 border-[#eceae3]/15 px-5 py-3 ${LABEL}`}>
          <span>Releases · github.com/Uncoil-dev/Uncoil</span>
          <a href={`${REPO_URL}/releases`} className="inline-flex items-center gap-1 text-[#eceae3]/60 hover:text-[#eceae3]">All <ArrowUpRight className="size-3.5" aria-hidden="true" /></a>
        </figcaption>
        {proof.releases.length ? (
          <ol className="font-mono text-sm">
            {proof.releases.map((r, i) => (
              <li key={r.tag} className="border-b border-[#eceae3]/10 last:border-b-0">
                <a href={r.url} className="grid grid-cols-[6.5rem_4.5rem_1fr] items-center gap-4 px-5 py-3 hover:bg-[#eceae3]/5">
                  <span className={i === 0 ? "text-[#eceae3]" : "text-[#eceae3]/75"}>{r.tag}</span>
                  <span className="text-[#eceae3]/55">{r.date}</span>
                  <span className="text-right text-[#eceae3]/55">{r.changes ? plural(r.changes, "change") : ""}</span>
                </a>
              </li>
            ))}
          </ol>
        ) : (
          <p className="px-5 py-6 font-mono text-sm text-[#eceae3]/60">See every release on GitHub.</p>
        )}
      </figure>
    </div>
  );
}

/** A bridge plank from the pixel world, in ink, between facts on the moving strip. */
function Plank() {
  const cell = useCell();
  return (
    <svg viewBox="0 0 8 3" width={8 * cell} height={3 * cell} shapeRendering="crispEdges" className="shrink-0" aria-hidden="true">
      <rect width="8" height="2" fill="#090909" /><rect x="1" y="2" width="6" height="1" fill="#090909" />
    </svg>
  );
}

/* 5 · Moving facts: the homepage's sliding strip, in ink on cream, with a still yellow tab. */
function Drift({ proof }: { proof: RepoProof }) {
  const calm = useCalm();
  const [hover, setHover] = useState(false);
  const r = latest(proof);
  const facts = [
    "Sets itself up from Claude Code, Cursor or Codex",
    "Records OpenAI, Anthropic and LangGraph",
    proof.stars === null ? "MIT open source" : `MIT open source, ★ ${proof.stars} on GitHub`,
    ...(r ? [`${r.tag} shipped ${r.date}`] : []),
  ];
  const run = [...facts, ...facts, ...facts, ...facts];
  return (
    <div className="flex items-stretch border-y-2 border-[#090909]">
      <a href={SIGN_UP} className="z-10 flex shrink-0 items-center gap-3 border-r-2 border-[#090909] bg-[#f4d44d] px-5 font-pixel text-[clamp(1.3rem,2vw,1.9rem)] leading-none tracking-[-0.05em] hover:bg-[#fff4b5] md:px-8">
        Free. No card. <ArrowRight className="size-5" aria-hidden="true" />
      </a>
      <ul className="sr-only">{facts.map((f) => <li key={f}>{f}</li>)}</ul>
      <div className="min-w-0 flex-1 overflow-hidden py-5" aria-hidden="true" onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}>
        <motion.div className="flex w-max items-center gap-[0.8em] whitespace-nowrap font-pixel text-[clamp(1.5rem,2.6vw,2.4rem)] leading-none tracking-[-0.05em]"
          animate={calm || hover ? undefined : { x: ["0%", "-50%"] }} transition={{ duration: 80, ease: "linear", repeat: Infinity }}>
          {run.map((f, i) => (
            <span key={`${f}-${i}`} className="flex items-center gap-[0.8em]">{f}<Plank /></span>
          ))}
        </motion.div>
      </div>
    </div>
  );
}

export const TAKES = [
  { id: 1, name: "Ledger", Strip: Ledger },
  { id: 2, name: "One sentence", Strip: Sentence },
  { id: 3, name: "Labelled tiles", Strip: Tiles },
  { id: 4, name: "Ship log", Strip: ShipLog },
  { id: 5, name: "Moving facts", Strip: Drift },
] as const;

/** One take of the proof strip, on the cream ground right under the hero. */
export function ProofStrip({ v, proof }: { v: number; proof: RepoProof }) {
  const take = TAKES.find((t) => t.id === v) ?? TAKES[0];
  const flush = take.id === 5;
  return (
    <MotionConfig reducedMotion="user">
      <section aria-label="Works with, open source, latest release and price" className={`bg-[#eceae3] text-[#090909] ${flush ? "py-10 md:py-12" : "px-5 py-10 md:px-10 md:py-14"}`}>
        <take.Strip proof={proof} />
      </section>
    </MotionConfig>
  );
}
