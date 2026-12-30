"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Check, Copy } from "lucide-react";
import { appHref } from "@/lib/app-links";
import type { ProductFeatureSlug } from "@/lib/product-features";
import { MotionConfig } from "framer-motion";
import { TrailScene } from "@/components/marketing/chrome/trail-scene";
import { ManualCopy, useCopy } from "@/components/marketing/home/copy-prompt";
import { spritePaths } from "@/components/marketing/home/kit";
import { BY_HAND } from "@/components/marketing/home/prompt";
import { BODY, H2, HERO, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { snippets } from "@/components/marketing/pages/code-section";
import { Faq } from "@/components/marketing/home/faq";
import { PAPER } from "@/components/marketing/home/hero";
import { GRID, GRID_RICH, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { Setup } from "@/components/marketing/home/setup";
import { FEATURES } from "./feature-data";
import { FeatureClosing, FeatureHero, ReadIt, RunBento } from "./feature-sections";
import { SHOTS } from "./feature-shots";
import { ICONS, type IconName } from "./feature-icons";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2";
const Arrow = () => <ArrowRight className="size-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;

export function Eyebrow({ children, on }: { children: string; on: "ink" | "cream" }) {
  return (
    <p className={`flex items-center gap-3 ${LABEL}`}>
      <span className={`size-2 ${on === "ink" ? "bg-[#f4d44d]" : "bg-[#090909]"}`} aria-hidden="true" />
      {children}
    </p>
  );
}

export function Icon({ name, size = 60 }: { name: IconName; size?: number }) {
  const { cream, yellow } = spritePaths(ICONS[name]);
  return (
    <svg viewBox="0 0 12 12" width={size} height={size} shapeRendering="crispEdges" className="shrink-0" aria-hidden="true">
      <path d={cream} fill="currentColor" />
      <path d={yellow} fill="#f4d44d" />
    </svg>
  );
}

export type InsideItem = readonly [icon: IconName, title: string, body: string];

/** Four things, each with its own icon. One box at a time is lit. */
export function Inside({ eyebrow = "What's inside", heading, items }: { eyebrow?: string; heading: string; items: readonly InsideItem[] }) {
  const calm = useCalm();
  const [lit, setLit] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (calm || held) return;
    const id = window.setInterval(() => setLit((v) => (v + 1) % 4), 2600);
    return () => window.clearInterval(id);
  }, [calm, held]);
  return (
    <section className="bg-[#090909] pb-16 pt-16 text-[#eceae3] md:pb-20 md:pt-24" aria-labelledby="inside">
      <div className={WRAP}>
        <Eyebrow on="ink">{eyebrow}</Eyebrow>
        <h2 id="inside" className={`mt-6 max-w-4xl ${H2}`}>{heading}</h2>
        <ul className="mt-10 grid border-l-2 border-t-2 border-[#eceae3] sm:grid-cols-2 lg:grid-cols-4" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
          {items.map(([icon, title, body], i) => {
            const on = !held && i === lit;
            return (
              <li key={title} className={`group flex flex-col sm:min-h-[19rem] border-b-2 border-r-2 border-[#eceae3] p-6 transition-colors duration-500 hover:bg-[#eceae3] hover:text-[#090909] md:p-7 ${on ? "bg-[#eceae3] text-[#090909]" : ""}`}>
                <Icon name={icon} />
                <h3 className="mt-auto pt-8 font-pixel text-[1.9rem] leading-[0.95] tracking-[-0.05em]">{title}</h3>
                <p className="mt-3 text-[15px] leading-6 opacity-75">{body}</p>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

const INSTALL = { ts: "npm install \"@uncoil.dev/sdk\"", py: "pip install uncoil-sdk" } as const;
const LANGS = { ts: "TypeScript", py: "Python" } as const;

/** How much work it is to turn on: the code for this page's topic, ready to copy. */
export function TurnOn({ slug }: { slug: string }) {
  const snippet = snippets[slug];
  const [lang, setLang] = useState<"ts" | "py">("ts");
  const { done, manual, copy, closeManual } = useCopy();
  const langs = !snippet || snippet.py ? (["ts", "py"] as const) : (["ts"] as const);
  const shown = langs.some((l) => l === lang) ? lang : "ts";
  const code = snippet ? (shown === "py" && snippet.py ? snippet.py : snippet.ts) : BY_HAND.find((b) => b.id === shown)!.code;
  return (
    <section className="bg-[#090909] pb-16 text-[#eceae3] md:pb-24" aria-labelledby="turn-on">
      <div className={`${WRAP} grid gap-10 border-t-2 border-[#eceae3]/20 pt-14 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16 md:pt-20`}>
        <div>
          <Eyebrow on="ink">Turn it on</Eyebrow>
          <h2 id="turn-on" className={`mt-6 ${H2} !text-[clamp(2.4rem,4.4vw,4.25rem)]`}>{snippet ? snippet.title : "Two lines. Then it's on."}</h2>
          <p className={`mt-6 max-w-md text-[#eceae3]/70 ${BODY}`}>{snippet ? snippet.lede : "Add the SDK once at startup. Every model call and tool call your agent makes is recorded from there."}</p>
          <p className="mt-8 inline-block border-2 border-[#eceae3] px-4 py-3 font-mono text-[12px]">
            <span className="select-none text-[#f4d44d]">$ </span>
            {INSTALL[shown]}
          </p>
        </div>
        <div className="min-w-0 self-start border-2 border-[#eceae3] shadow-[10px_10px_0_0_#f4d44d]">
          <div className="relative flex items-center justify-between border-b-2 border-[#eceae3]">
            <div role="tablist" aria-label="Language" className={`flex ${LABEL}`}>
              {langs.map((l) => (
                <button key={l} type="button" role="tab" aria-selected={l === shown} onClick={() => setLang(l)} className={`min-h-11 px-4 transition-colors ${l === shown ? "bg-[#eceae3] text-[#090909]" : "text-[#eceae3]/60 hover:text-[#eceae3]"} ${ring} focus-visible:outline-[#f4d44d]`}>
                  {LANGS[l]}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => copy("code", code)} aria-label="Copy code" className={`grid size-11 place-items-center hover:bg-[#f4d44d] hover:text-black ${ring} focus-visible:outline-[#f4d44d]`}>
              {done === "code" ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
            </button>
            {manual === "code" && <ManualCopy text={code} onClose={closeManual} className="right-0 top-11" />}
            <span className="sr-only" role="status">{done === "code" ? "Copied" : ""}</span>
          </div>
          <pre className="overflow-x-auto p-5 font-mono text-[12px] leading-6 text-[#eceae3]/90 md:p-7 md:text-[13px] md:leading-7">
            <code>{code}</code>
          </pre>
        </div>
      </div>
    </section>
  );
}

export type NextLink = { href: string; title: string; sub: string };

/** The last word: start free, or walk on to a neighbouring page. */
export function Closing({ line = "Start free.", label, next }: { line?: string; label: string; next: readonly NextLink[] }) {
  return (
    <section className="bg-[#eceae3] pt-6 text-[#090909] md:pt-10" aria-label="Start free">
      <div className={`${WRAP} grid gap-14 lg:grid-cols-2 lg:gap-20`}>
        <div>
          <p className={`${HERO} !text-[clamp(3rem,7vw,6.5rem)]`}>{line}</p>
          <p className={`mt-4 max-w-md text-[#090909]/70 ${BODY}`}>50,000 spans a month, no card. Your first run shows up minutes after you add the SDK.</p>
          <div className="mt-8 flex flex-wrap gap-4">
            <Link href={appHref("/sign-up")} className={primary("cream")}>Start free <Arrow /></Link>
            <Link href="/pricing" className={secondary("cream")}>See pricing</Link>
          </div>
        </div>
        <nav aria-label={label} className="lg:pt-3">
          <p className={`text-[#090909]/60 ${LABEL}`}>Keep walking</p>
          <ul className="mt-5 border-t-2 border-[#090909]">
            {next.map(({ href, title, sub }) => (
              <li key={href} className="border-b-2 border-[#090909]">
                <Link href={href} className={`group flex items-center justify-between gap-6 px-1 py-5 transition-colors hover:bg-[#090909] hover:px-5 hover:text-[#eceae3] ${ring} focus-visible:outline-[#090909]`}>
                  <span>
                    <span className="block font-pixel text-[1.9rem] leading-none tracking-[-0.05em]">{title}</span>
                    <span className="mt-2 block text-[15px] opacity-70">{sub}</span>
                  </span>
                  <Arrow />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <TrailScene morning loop={false} target={0.86} flagAt={0.9} stars={0} relief={0.6} className="mt-14 h-[160px] md:h-[200px]" />
    </section>
  );
}

export type FeaturePageProps = { slug: ProductFeatureSlug; faq: readonly { q: string; a: string }[]; related: readonly ProductFeatureSlug[] };

const INK = { backgroundColor: "#090909" };

/**
 * A /product/<feature> page, built from the homepage's parts, top to bottom: the feature in one
 * line over the live demo, what it adds to a run, how to read it on a real screen, setup, questions
 * and a way in. Each section answers one question a buyer has, and neighbours differ in shape.
 */
export function FeaturePage({ slug, faq, related }: FeaturePageProps) {
  const c = FEATURES[slug];
  const snippet = snippets[slug];
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3]">
        <FeatureHero c={c} />
        <SeamBand from={PAPER} to={INK} kind="dissolve" seed={3} />
        <RunBento c={c} />
        <SeamBand from={INK} to={GRID} kind="stairs" seed={4} />
        <PaperGround marks="trace">
          <ReadIt c={c} shot={SHOTS[slug]} />
        </PaperGround>
        <PaperGround marks="setup">
          <Setup n="03" title={snippet ? snippet.title : "Two lines. Then it's on."} lede={snippet ? snippet.lede : "Paste the prompt into your coding agent, or add the SDK by hand. Every model call and tool call your agent makes is recorded from there."} code={snippet ? { ts: snippet.ts, py: snippet.py } : undefined} />
        </PaperGround>
        <PaperGround marks="answers" rich>
          <Faq n="04" title="Questions about it." items={faq.map((f) => [f.q, f.a] as const)} />
        </PaperGround>
        <SeamBand from={GRID_RICH} to={INK_GRID} kind="scan" seed={6} />
        <FeatureClosing c={c} related={related.map((s) => ({ href: `/product/${s}`, title: FEATURES[s].name, sub: FEATURES[s].headline }))} />
      </div>
    </MotionConfig>
  );
}
