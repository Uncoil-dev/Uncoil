"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { MotionConfig, useInView } from "framer-motion";
import { ArrowRight, Check, Copy } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { docsHrefForUseCase } from "@/lib/use-case-docs";
import { useCases, type UseCaseSlug } from "@/lib/use-cases";
import { FEATURES } from "@/components/marketing/feature/feature-data";
import { ICONS, type IconName } from "@/components/marketing/feature/feature-icons";
import { CopyPromptButton, ManualCopy, useCopy } from "@/components/marketing/home/copy-prompt";
import { MAIL } from "@/components/marketing/home/founder";
import { spritePaths } from "@/components/marketing/home/kit";
import { GRID_RICH, INK_GRID, InkMarks, PaperGround } from "@/components/marketing/home/paper";
import { Band, DarkField } from "@/components/marketing/home/rounds/dark-field";
import { Shot } from "@/components/marketing/home/rounds/shot";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { BODY, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { snippets } from "@/components/marketing/pages/code-section";
import { USE_CASES, type UseCaseCopy } from "./use-case-data";
import { SCREENS } from "./use-case-screens";

type Page = (typeof useCases)[UseCaseSlug];

const WRAP = "relative mx-auto w-full max-w-[1280px]";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-4";
const Arrow = () => <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;
const hotStep = (c: UseCaseCopy) => c.rows.findIndex((r) => r.flag);

/** One of the product's pixel icons, drawn in the text colour with its yellow pixels. */
function Pixel({ name, size = 40 }: { name: IconName; size?: number }) {
  const { cream, yellow } = spritePaths(ICONS[name]);
  return (
    <svg viewBox="0 0 12 12" width={size} height={size} shapeRendering="crispEdges" className="shrink-0" aria-hidden="true">
      <path d={cream} fill="currentColor" />
      <path d={yellow} fill="#f4d44d" />
    </svg>
  );
}

/** The top: which agent the page is for, what Uncoil does about it, and a real failed run from the demo project. */
function Top({ slug, page, c }: { slug: UseCaseSlug; page: Page; c: UseCaseCopy }) {
  return (
    <section className="px-5 pb-10 pt-12 md:px-10 md:pb-12 md:pt-16" aria-labelledby="case-title">
      <div className={`${WRAP} grid items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14`}>
        <div>
          <h1 id="case-title" className="font-pixel normal-case text-[clamp(3rem,6.2vw,6.25rem)] leading-[0.88] tracking-[-0.07em] text-balance">
            {page.title}
            <span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
            <span className="mt-4 block text-[clamp(1.6rem,2.5vw,2.4rem)] leading-[0.95] tracking-[-0.05em] text-[#090909]/45">{page.statement}</span>
          </h1>
          <p className={`mt-7 max-w-[34rem] text-[#090909]/75 ${BODY}`}>{c.lead}</p>
          <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
            <Link href={appHref("/sign-up")} className={`w-full sm:w-auto ${primary("cream")}`}>
              Start free <Arrow />
            </Link>
            <Link href={docsHrefForUseCase(slug)} className={`w-full sm:w-auto ${secondary("cream")}`}>
              Read the docs
            </Link>
          </div>
        </div>
        <figure>
          <div className="border-2 border-[#090909] bg-[#0b0d10] shadow-[10px_10px_0_0_#f4d44d] md:shadow-[14px_14px_0_0_#f4d44d]">
            <Shot src="/images/product-screens/trace-2.webp" w={2000} h={958} crop={{ x: 0, y: 0, w: 2000, h: 958 }} mark={{ x: 6, y: 634, w: 1058, h: 72 }} alt="A failed run in Uncoil's trace view: five steps, the lookup_order step marked as the one that failed, and its error and input on the right." />
          </div>
          <figcaption className="mt-6 max-w-[46ch] text-[15px] leading-6 text-[#090909]/65">
            A real failed run in the demo project. Every step is recorded and the one that broke is marked, whatever kind of agent you run.
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

/**
 * How agents like this one break: the run's five steps in a row, lit one by one when the section
 * scrolls into view, stopping on the step that went wrong. Picking a step shows what Uncoil
 * records there; the panel keeps one height, so nothing below moves.
 */
function Breaks({ page, c }: { page: Page; c: UseCaseCopy }) {
  const calm = useCalm();
  const hot = hotStep(c);
  const n = c.rows.length;
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.2 });
  const [lit, setLit] = useState(-1);
  const [on, setOn] = useState(hot);
  const shownLit = calm ? n - 1 : lit;

  useEffect(() => {
    if (!seen || calm) return;
    let i = -1;
    const t = setInterval(() => {
      i += 1;
      setLit(i);
      if (i >= n - 1) clearInterval(t);
    }, 520);
    return () => clearInterval(t);
  }, [seen, calm, n]);

  const row = c.rows[on];
  return (
    <section className="relative bg-[#090909] px-5 py-14 text-[#eceae3] md:px-10 md:py-20" aria-labelledby="breaks">
      <DarkField />
      <div className={WRAP} ref={ref}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end lg:gap-12">
          <h2 id="breaks" className="font-pixel text-[clamp(2.4rem,4.4vw,4.4rem)] leading-[0.9] tracking-[-0.07em] text-balance">{page.failure}</h2>
          <p className="max-w-[40ch] text-lg leading-8 text-[#eceae3]/75 lg:pb-2">
            One run, step by step, and the step where it goes wrong. Pick a step to see what Uncoil records there.
          </p>
        </div>

        <ol className="mt-10 grid gap-3 md:mt-12 md:grid-cols-5 md:gap-8">
          {c.rows.map((r, i) => {
            const isHot = i === hot && shownLit >= hot;
            const picked = i === on;
            const reached = i <= shownLit;
            return (
              <li key={r.label} className="relative">
                <button
                  type="button"
                  onClick={() => setOn(i)}
                  aria-pressed={picked}
                  className={`flex h-full w-full items-center gap-4 border-2 p-4 text-left transition-[background-color,border-color,color,opacity,box-shadow] duration-300 md:min-h-[13.5rem] md:flex-col md:items-start md:gap-0 ${ring} focus-visible:outline-[#f4d44d] ${
                    isHot
                      ? "border-[#090909] bg-[#f4d44d] text-[#090909] shadow-[6px_6px_0_0_#eceae3]"
                      : picked
                        ? "border-[#eceae3] bg-[#eceae3] text-[#090909]"
                        : reached
                          ? "border-[#eceae3]/45 hover:border-[#eceae3]"
                          : "border-[#eceae3]/15 opacity-40"
                  }`}
                >
                  <Pixel name={c.icons[i]} size={44} />
                  <span className="min-w-0 md:mt-auto md:pt-6">
                    <span className={`block ${LABEL} ${isHot || picked ? "text-[#090909]/65" : "text-[#eceae3]/55"}`}>
                      Step {i + 1}
                      {r.flag && reached ? ` · ${c.flagTag}` : ""}
                    </span>
                    <span className="mt-2 block font-pixel text-[clamp(1.35rem,1.75vw,1.7rem)] leading-[0.95] tracking-[-0.05em]">{r.label}</span>
                    <span className={`mt-2 block font-mono text-[12px] leading-5 ${isHot || picked ? "text-[#090909]/70" : "text-[#eceae3]/55"}`}>{r.note}</span>
                  </span>
                </button>
                {i < n - 1 && (
                  <svg aria-hidden="true" viewBox="0 0 32 12" className={`absolute -right-8 top-1/2 hidden w-8 -translate-y-1/2 transition-opacity duration-300 md:block ${i < shownLit ? "opacity-100" : "opacity-25"}`}>
                    <path d="M2 6 H26 M20 1 L27 6 L20 11" fill="none" stroke="#eceae3" strokeOpacity="0.7" strokeWidth="1.5" />
                  </svg>
                )}
              </li>
            );
          })}
        </ol>

        <div className="mt-10 grid border-t-2 border-[#eceae3]/15 pt-6 md:mt-12" aria-live="polite">
          {c.rows.map((r, i) => (
            <div key={r.label} aria-hidden={i !== on} className={`[grid-area:1/1] grid gap-3 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-12 ${i === on ? "" : "invisible"}`}>
              <p className="font-mono text-[13px] tracking-[0.08em] text-[#f4d44d]">
                What Uncoil shows at step {i + 1}
              </p>
              <p className="max-w-[52ch] text-[clamp(1.25rem,1.9vw,1.6rem)] leading-snug">{c.steps[i]}</p>
            </div>
          ))}
        </div>
        <span className="sr-only">Step {on + 1}: {row.label}</span>
      </div>
    </section>
  );
}

/**
 * Which screens to open: the three product pages this kind of agent leans on, as questions on the
 * paper, and the real screen for the open one on the dark block beside them. Each is a real tab;
 * all screens share one cell, so the section keeps its height whichever is open.
 */
function Screens({ c }: { c: UseCaseCopy }) {
  const [on, setOn] = useState(0);
  return (
    <section className="relative isolate px-5 py-12 text-[#090909] md:px-10 md:py-16 lg:py-0" aria-labelledby="screens">
      {/* The dark section above carries on down the right side, behind the screens, out to the edge. */}
      <span
        aria-hidden="true"
        className="absolute inset-y-0 right-0 -z-10 hidden bg-[#090909] lg:block"
        style={{ left: "calc((100% - min(1280px, 100% - 80px)) / 2 + (min(1280px, 100% - 80px) - 48px) / 3 + 48px)" }}
      >
        <DarkField edges="bottom" />
      </span>
      <div className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-12`}>
        <div className="lg:py-16">
          <h2 id="screens" className="font-pixel text-[clamp(2.4rem,3.4vw,3.5rem)] leading-[0.9] tracking-[-0.07em] text-balance">
            Three screens do most of the work.
          </h2>
          <div role="tablist" aria-label="Screens" className="mt-8 grid gap-2">
            {c.tools.map(([slug, why], i) => (
              <button
                key={slug}
                type="button"
                role="tab"
                id={`screen-tab-${i}`}
                aria-selected={on === i}
                aria-controls="screen-panel"
                onClick={() => setOn(i)}
                className={`flex w-full items-start gap-4 border-r-2 py-3 pr-6 text-left transition-[opacity,border-color] duration-300 ${ring} focus-visible:outline-[#090909] ${on === i ? "border-[#090909]" : "border-black/15 opacity-50 hover:opacity-80"}`}
              >
                <Pixel name={FEATURE_ICON[slug]} size={36} />
                <span className="min-w-0">
                  <span className="block font-pixel text-[clamp(1.4rem,1.9vw,1.75rem)] leading-none tracking-[-0.05em]">{FEATURES[slug].name}</span>
                  <span className="mt-1.5 block text-[15px] leading-6 text-black/70">{why}</span>
                </span>
              </button>
            ))}
          </div>
          <div className="mt-6 grid">
            {c.tools.map(([slug], i) => (
              <Link
                key={slug}
                href={`/product/${slug}`}
                tabIndex={i === on ? 0 : -1}
                aria-hidden={i !== on}
                className={`[grid-area:1/1] inline-flex min-h-11 items-center gap-2 text-[15px] underline underline-offset-4 hover:text-black/60 ${ring} focus-visible:outline-[#090909] ${i === on ? "" : "invisible"}`}
              >
                See {FEATURES[slug].name.toLowerCase()} <Arrow />
              </Link>
            ))}
          </div>
        </div>

        <div className="relative flex items-center bg-[#090909] px-5 pb-14 pt-10 md:px-10 lg:bg-transparent lg:py-20 lg:pl-4 lg:pr-0">
          <div id="screen-panel" role="tabpanel" aria-labelledby={`screen-tab-${on}`} className="relative grid w-full">
            {c.tools.map(([slug], i) => (
              <div key={slug} aria-hidden={i !== on} className={`[grid-area:1/1] self-center ${i === on ? "" : "invisible"}`}>
                {SCREENS[slug]}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

const FEATURE_ICON: Record<keyof typeof FEATURES, IconName> = {
  "trace-viewer": "timeline",
  "cost-dashboard": "coin",
  "tool-calls": "plug",
  "llm-calls": "chip",
  failures: "error",
  reports: "printer",
  "runtime-control": "ceiling",
  "evaluation-engine": "check",
  lifecycle: "retry",
};

const INSTALL = { ts: "npm install @uncoil.dev/sdk", py: "pip install uncoil-sdk" } as const;

/**
 * What to record: a ledger on paper, one ruled line per thing worth sending from this kind of
 * agent and why, beside the code that sends it.
 */
function Record({ slug, page, c }: { slug: UseCaseSlug; page: Page; c: UseCaseCopy }) {
  const snippet = snippets[slug];
  const [lang, setLang] = useState<"ts" | "py">("ts");
  const { done, manual, copy, closeManual } = useCopy();
  const langs = snippet.py ? (["ts", "py"] as const) : (["ts"] as const);
  const code = lang === "py" && snippet.py ? snippet.py : snippet.ts;
  return (
    <section className="px-5 pb-16 pt-14 md:px-10 md:pb-24 md:pt-20" aria-labelledby="record">
      <div className={WRAP}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end lg:gap-12">
          <h2 id="record" className="font-pixel text-[clamp(2.4rem,4.4vw,4.4rem)] leading-[0.9] tracking-[-0.07em] text-balance">{c.records}</h2>
          <p className="max-w-[40ch] text-lg leading-8 text-black/70 lg:pb-2">{snippet.lede}</p>
        </div>
        <div className="mt-10 grid gap-12 md:mt-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-12">
          <table className="w-full border-collapse self-start text-left">
            <caption className="sr-only">What to record from {page.title.toLowerCase()}, and why</caption>
            <thead>
              <tr className={`border-b-2 border-[#090909] ${LABEL} text-black/55`}>
                <th scope="col" className="pb-3 pr-6 font-normal">Record</th>
                <th scope="col" className="pb-3 font-normal">So you can see</th>
              </tr>
            </thead>
            <tbody>
              {c.signals.map(([icon, why], i) => (
                <tr key={icon} className="border-b border-[#090909]/25 align-top">
                  <th scope="row" className="py-5 pr-6 font-normal md:w-[44%]">
                    <span className="flex items-center gap-3">
                      <Pixel name={icon} size={32} />
                      <span className="font-pixel text-[clamp(1.3rem,1.7vw,1.6rem)] leading-none tracking-[-0.05em]">{page.signals[i].split(" — ")[0]}</span>
                    </span>
                  </th>
                  <td className="py-5 text-[15px] leading-6 text-black/75 md:text-base md:leading-7">{why}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="min-w-0 self-start">
            <p className="font-pixel text-[clamp(1.5rem,2vw,1.9rem)] leading-[0.95] tracking-[-0.05em]">{snippet.title}</p>
            <div className="mt-5 border-2 border-[#090909] bg-[#090909] text-[#eceae3]">
              <div className="relative flex items-center justify-between border-b-2 border-[#eceae3]/20">
                <div role="tablist" aria-label="Language" className={`flex ${LABEL}`}>
                  {langs.map((l) => (
                    <button key={l} type="button" role="tab" aria-selected={l === lang} onClick={() => setLang(l)} className={`min-h-11 px-4 transition-colors ${l === lang ? "bg-[#eceae3] text-[#090909]" : "text-[#eceae3]/60 hover:text-[#eceae3]"} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d]`}>
                      {l === "ts" ? "TypeScript" : "Python"}
                    </button>
                  ))}
                </div>
                <button type="button" onClick={() => copy("code", code)} aria-label="Copy code" className="grid size-11 place-items-center hover:bg-[#f4d44d] hover:text-black focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d]">
                  {done === "code" ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                </button>
                {manual === "code" && <ManualCopy text={code} onClose={closeManual} className="right-0 top-11" />}
                <span className="sr-only" role="status">{done === "code" ? "Copied" : ""}</span>
              </div>
              <pre tabIndex={0} aria-label="Code sample" className="overflow-x-auto p-5 font-mono text-[12px] leading-6 text-[#eceae3]/90 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d] md:text-[13px]">
                <code>{code}</code>
              </pre>
              <p className="border-t-2 border-[#eceae3]/20 px-5 py-3 font-mono text-[12px] text-[#eceae3]/70">
                <span className="select-none text-[#f4d44d]">$ </span>
                {INSTALL[lang]}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Five small squares, one per step of a run, the step that went wrong in yellow. */
function Strip({ c, on }: { c: UseCaseCopy; on: boolean }) {
  return (
    <span aria-hidden="true" className="flex gap-1">
      {c.rows.map((r) => (
        <span key={r.label} className={`size-3 ${r.flag ? "bg-[#f4d44d]" : on ? "bg-[#090909]/20" : "bg-[#eceae3]/15"}`} />
      ))}
    </span>
  );
}

/**
 * The closing, in the shape of the homepage's "pick your agent": this page's agent already picked
 * and lifted, and three neighbouring agents to read next, each with the way its run breaks.
 */
function Close({ slug, page, c }: { slug: UseCaseSlug; page: Page; c: UseCaseCopy }) {
  const cards = [slug, ...c.next];
  return (
    <section style={INK_GRID} className="relative isolate z-10 overflow-x-clip px-5 pb-24 pt-14 text-[#eceae3] md:px-10 md:pb-32 md:pt-20" aria-labelledby="close">
      <InkMarks marks="caseClose" />
      {/* One pixel band across the join with the footer, so neither edge is a flat line. */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 -bottom-[132px] h-[264px] overflow-hidden">
        <Band at="mid" seed={17} rows={22} />
      </span>
      <div className={`${WRAP} z-10`}>
        <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16">
          <h2 id="close" className="font-pixel text-[clamp(2.6rem,5.4vw,5.25rem)] leading-[0.88] tracking-[-0.07em]">
            {c.closing.replace(/\.$/, "")}
            <span className="text-[#f4d44d]">.</span>
            <span className="block text-[#eceae3]/45">Free to start.</span>
          </h2>
          <p className={`max-w-[30rem] text-[#eceae3]/75 ${BODY}`}>
            Add the SDK and your first run shows up in minutes, with every step recorded and the one that broke marked.
          </p>
        </div>

        <ul className="mt-10 grid grid-cols-1 gap-3 sm:grid-cols-2 md:mt-14 md:gap-4 lg:grid-cols-4">
          {cards.map((s) => {
            const here = s === slug;
            const u = useCases[s];
            const body = (
              <>
                <span>
                  <span className={`${LABEL} ${here ? "text-[#090909]/60" : "text-[#eceae3]/50"}`}>{here ? "Your agent" : "Read next"}</span>
                  <span className="mt-3 block font-pixel text-[clamp(1.6rem,2.2vw,2.1rem)] leading-none tracking-[-0.05em]">{u.title}</span>
                  <span className={`mt-2 block text-[15px] leading-6 ${here ? "text-[#090909]/70" : "text-[#eceae3]/60"}`}>{u.statement}</span>
                </span>
                <span className="mt-6 block">
                  <Strip c={USE_CASES[s]} on={here} />
                  <span className={`mt-3 block font-mono text-[12px] leading-5 ${here ? "text-[#090909]/80" : "text-[#eceae3]/55"}`}>{u.failure}</span>
                </span>
              </>
            );
            const box = "flex h-full min-h-[210px] flex-col justify-between border-2 p-4 text-left md:p-5";
            return (
              <li key={s}>
                {here ? (
                  <div className={`${box} -translate-x-0.5 -translate-y-0.5 border-[#eceae3] bg-[#eceae3] text-[#090909] shadow-[8px_8px_0_0_#f4d44d]`} aria-current="page">
                    {body}
                  </div>
                ) : (
                  <Link href={`/use-cases/${s}`} className={`${box} border-[#eceae3]/25 bg-[#090909] text-[#eceae3] transition-colors duration-200 hover:border-[#eceae3]/70 ${ring} focus-visible:outline-[#f4d44d]`}>
                    {body}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>

        <div className="mt-12 flex flex-col items-start gap-4 sm:flex-row sm:flex-wrap sm:items-center md:mt-14">
          <Link href={appHref("/sign-up")} className={primary("ink")}>
            Start free <Arrow />
          </Link>
          <CopyPromptButton wide label="Copy the setup prompt" className={secondary("ink")} />
        </div>
        <a
          href={`mailto:${MAIL}?subject=${encodeURIComponent(`Set up Uncoil on my ${page.title.toLowerCase()}`)}`}
          className="mt-6 inline-block text-[15px] text-[#eceae3]/65 underline decoration-[#eceae3]/30 underline-offset-4 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d]"
        >
          No card needed. Rather have help? Email me and I&apos;ll set it up with you.
        </a>
      </div>
    </section>
  );
}

/**
 * A /use-cases/<slug> page, built from the homepage's parts: the agent and a real failed run, how
 * this kind of run breaks, the three screens to open, what to record and the code for it, and the
 * agent picked in the closing. Each section answers one buyer question in its own layout.
 */
export function UseCasePage({ slug }: { slug: UseCaseSlug }) {
  const page = useCases[slug];
  const c = USE_CASES[slug];
  return (
    <MotionConfig reducedMotion="user">
      <div className="overflow-x-clip bg-[#eceae3] text-[#090909]">
        <PaperGround marks="caseTop" rich>
          <Top slug={slug} page={page} c={c} />
        </PaperGround>
        <SeamBand from={GRID_RICH} to={{ backgroundColor: "#090909" }} kind="stairs" seed={3} />
        <Breaks page={page} c={c} />
        <PaperGround marks="caseScreens" className="z-20">
          <Screens c={c} />
        </PaperGround>
        <PaperGround marks="caseRecord" rich>
          <Record slug={slug} page={page} c={c} />
        </PaperGround>
        <SeamBand from={GRID_RICH} to={INK_GRID} kind="dissolve" seed={9} />
        <Close slug={slug} page={page} c={c} />
      </div>
    </MotionConfig>
  );
}
