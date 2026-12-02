"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Check, Copy } from "lucide-react";
import { appHref } from "@/lib/app-links";
import type { ProductFeatureSlug } from "@/lib/product-features";
import { TrailScene } from "@/components/marketing/chrome/trail-scene";
import { ManualCopy, useCopy } from "@/components/marketing/home/copy-prompt";
import { spritePaths } from "@/components/marketing/home/kit";
import { BY_HAND } from "@/components/marketing/home/prompt";
import { BODY, H2, HERO, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { snippets } from "@/components/marketing/pages/code-section";
import { DitherSeam } from "@/components/marketing/pricing/dither-seam";
import { PathStrip } from "@/components/marketing/pricing/path-strip";
import { LiveDemo } from "@/components/marketing/pricing/pricing-proof";
import { AskTheRobot } from "@/components/marketing/pricing/pricing-questions";
import { FEATURES, type FeatureCopy } from "./feature-data";
import { ICONS, type IconName } from "./feature-icons";
import { FeatureScene } from "./feature-scene";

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

/** The top: what the feature is, one way in, and one run drawn the way this feature sees it. */
function Top({ c }: { c: FeatureCopy }) {
  return (
    <header className="[overflow:clip] bg-[#090909] text-[#eceae3]">
      <div className={`${WRAP} pt-10 md:pt-14`}>
        <p className={`text-[#eceae3]/60 ${LABEL}`}>Product · {c.name}</p>
        <div className="mt-4 grid items-end gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] lg:gap-16">
          <h1 className={`${HERO} !text-[clamp(2.8rem,6vw,5.75rem)]`}>{c.headline}</h1>
          <div>
            <p className={`text-[#eceae3]/75 ${BODY}`}>{c.lead}</p>
            <div className="mt-7 flex flex-wrap gap-4">
              <Link href={appHref("/sign-up")} className={primary("ink")}>Start free <Arrow /></Link>
              <a href="#see-it" className={secondary("ink")}>See it live</a>
            </div>
          </div>
        </div>
      </div>
      <div className={`${WRAP} mt-10 md:mt-14`}>
        <figure className="border-2 border-[#eceae3]">
          <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-1 border-b-2 border-[#eceae3] px-5 py-3">
            <p className={LABEL}>One run of a support agent</p>
            <p className="text-[14px] text-[#eceae3]/70">{c.run.key}</p>
          </div>
          <FeatureScene kind={c.scene} className="h-[200px] overflow-hidden md:h-[276px]" />
          <ol className="grid grid-cols-7 border-t-2 border-[#eceae3]" aria-label="The steps of the run">
            {c.run.steps.map((step, i) => (
              <li key={i} className={`px-1 py-3 text-center ${LABEL} max-md:text-[8px] max-md:tracking-normal ${i === c.run.hot?.[0] ? "bg-[#f4d44d] text-[#090909]" : "text-[#eceae3]/70"}`}>
                {step}
              </li>
            ))}
          </ol>
          {c.run.hot && (
            <figcaption className="flex items-center gap-3 border-t-2 border-[#eceae3] px-5 py-3 text-[15px]">
              <span className="size-2.5 shrink-0 bg-[#f4d44d]" aria-hidden="true" />
              {c.run.hot[1]}
            </figcaption>
          )}
        </figure>
      </div>
    </header>
  );
}

/** One bad run in three steps: the robot walks the stops and the screen plays the step it is on. */
function Story({ c }: { c: FeatureCopy }) {
  const [at, setAt] = useState(0);
  const [pinned, setPinned] = useState(false);
  const n = c.steps.length;
  return (
    <section className="bg-[#eceae3] pb-16 pt-8 text-[#090909] md:pb-24 md:pt-12" aria-labelledby="story">
      <div className={WRAP}>
        <Eyebrow on="cream">One bad run</Eyebrow>
        <h2 id="story" className={`mt-6 max-w-4xl ${H2}`}>{c.story}</h2>
        <PathStrip morning stops={[1 / 6, 1 / 2, 5 / 6]} wait={3.4} onStop={(i) => !pinned && i >= 0 && setAt(i)} className="mt-8 h-[84px] max-lg:hidden" />
        <ol className="grid border-l-2 border-t-2 border-[#090909] max-lg:mt-8 lg:grid-cols-3">
          {c.steps.map(([title, body], i) => (
            <li key={title} className="border-b-2 border-r-2 border-[#090909]">
              <button
                type="button"
                aria-pressed={i === at}
                onClick={() => {
                  setPinned(true);
                  setAt(i);
                }}
                className={`block h-full w-full p-5 text-left transition-colors duration-300 md:p-6 ${i === at ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/10"} ${ring} focus-visible:outline-[#090909]`}
              >
                <span className="block font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{title}</span>
                <span className={`mt-3 block text-[15px] leading-6 ${i === at ? "text-[#eceae3]/75" : "text-[#090909]/70"}`}>{body}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.65fr)] lg:gap-16">
          <div className="min-h-[420px] border-2 border-[#090909] bg-[#eceae3] p-5 shadow-[10px_10px_0_0_#090909] md:p-8">{c.stage({ p: (at + 0.999) / n, active: at, count: n })}</div>
          <div className="lg:pt-6">
            <p className={`text-[#090909]/60 ${LABEL}`}>Who it is for</p>
            <p className="mt-5 font-pixel text-[1.75rem] leading-[1.1] tracking-[-0.04em] text-balance">{c.who}</p>
          </div>
        </div>
      </div>
    </section>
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

const INSTALL = { ts: "npm install @uncoil.dev/sdk", py: "pip install uncoil-sdk" } as const;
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
          <p className={`mt-4 max-w-md text-[#090909]/70 ${BODY}`}>10,000 spans a month, no card. Your first run shows up minutes after you add the SDK.</p>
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

/**
 * A /product/<feature> page, top to bottom: what it is, the real screen, one bad run, what is
 * inside, the code, questions and a way in. Each section answers one question a buyer has.
 */
export function FeaturePage({ slug, faq, related }: FeaturePageProps) {
  const c = FEATURES[slug];
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <Top c={c} />
      <div id="see-it" className="scroll-mt-20">
        <LiveDemo tabs={c.demo} eyebrow="See it live" heading="Click around the real thing." note={c.demoNote} />
      </div>
      <DitherSeam from="ink" to="cream" />
      <Story c={c} />
      <Inside heading={c.inside} items={c.items} />
      <TurnOn slug={slug} />
      <DitherSeam from="ink" to="cream" shape="slope" />
      <AskTheRobot items={faq.map((f) => [f.q, f.a] as const)} heading="Ask the robot." />
      <Closing label="More of the product" next={related.map((s) => ({ href: `/product/${s}`, title: FEATURES[s].name, sub: FEATURES[s].headline }))} />
    </div>
  );
}
