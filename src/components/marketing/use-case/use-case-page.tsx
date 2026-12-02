"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import type { ProductFeatureSlug } from "@/lib/product-features";
import { docsHrefForUseCase } from "@/lib/use-case-docs";
import { useCases, type UseCaseSlug } from "@/lib/use-cases";
import { FEATURES } from "@/components/marketing/feature/feature-data";
import type { IconName } from "@/components/marketing/feature/feature-icons";
import { Closing, Eyebrow, Icon, Inside, TurnOn } from "@/components/marketing/feature/feature-page";
import { BODY, H2, H3, HERO, LABEL, primary, secondary } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { PathStrip } from "@/components/marketing/pricing/path-strip";
import { USE_CASES, type UseCaseCopy } from "./use-case-data";
import { UseCaseScene } from "./use-case-scene";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2";
const Arrow = () => <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />;

type Page = (typeof useCases)[UseCaseSlug];
const hotStep = (c: UseCaseCopy) => c.rows.findIndex((r) => r.flag);

/** The top: which agent this is for, one way in, and one run of that agent with the step that goes wrong. */
function Top({ slug, page, c }: { slug: UseCaseSlug; page: Page; c: UseCaseCopy }) {
  const hot = hotStep(c);
  return (
    <header className="[overflow:clip] bg-[#090909] pb-14 text-[#eceae3] md:pb-20">
      <div className={`${WRAP} pt-10 md:pt-14`}>
        <p className={`text-[#eceae3]/60 ${LABEL}`}>Use case · {page.title}</p>
        <div className="mt-4 grid items-end gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] lg:gap-16">
          <h1 className={`${HERO} !text-[clamp(2.8rem,6vw,5.75rem)]`}>{page.statement}</h1>
          <div>
            <p className={`text-[#eceae3]/75 ${BODY}`}>{c.lead}</p>
            <div className="mt-7 flex flex-wrap gap-4">
              <Link href={appHref("/sign-up")} className={primary("ink")}>Start free <Arrow /></Link>
              <Link href={docsHrefForUseCase(slug)} className={secondary("ink")}>Read the docs</Link>
            </div>
          </div>
        </div>
      </div>
      <div className={`${WRAP} mt-10 md:mt-14`}>
        <div className="border-2 border-[#eceae3]">
          <UseCaseScene icons={c.icons} hot={hot} className="h-[212px] overflow-hidden md:h-[324px]" />
          <p className="border-t-2 border-[#eceae3] px-5 py-3 text-[14px] text-[#eceae3]/70 md:hidden">
            One run, five steps. The yellow one is where it goes wrong: {c.rows[hot].label.toLowerCase()}.
          </p>
          {/* One name under each stone, so every picture above it says what it is. */}
          <ol className="grid-cols-5 border-t-2 border-[#eceae3] max-md:hidden md:grid">
            {c.rows.map((r, i) => (
              <li key={r.label} className={`px-3 py-4 text-center ${i > 0 ? "border-l-2 border-[#eceae3]" : ""} ${i === hot ? "bg-[#f4d44d] text-[#090909]" : ""}`}>
                <span className={`block opacity-60 ${LABEL}`}>{i === hot ? `Step ${i + 1} · ${c.flagTag}` : `Step ${i + 1}`}</span>
                <span className="mt-2 block font-pixel text-[1.35rem] leading-none tracking-[-0.05em]">{r.label}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </header>
  );
}

/** The failure, step by step: pick a step of the run and read what Uncoil shows there. */
function Run({ page, c }: { page: Page; c: UseCaseCopy }) {
  const calm = useCalm();
  const hot = hotStep(c);
  const [at, setAt] = useState(0);
  const [pinned, setPinned] = useState(false);
  const n = c.rows.length;
  useEffect(() => {
    if (calm || pinned) return;
    const id = window.setInterval(() => setAt((v) => (v + 1) % n), 3400);
    return () => window.clearInterval(id);
  }, [calm, pinned, n]);
  const shown = calm && !pinned ? hot : at;
  const row = c.rows[shown];
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="run">
      <div className={WRAP}>
        <Eyebrow on="cream">What goes wrong</Eyebrow>
        <h2 id="run" className={`mt-6 max-w-5xl ${H2}`}>{page.failure}</h2>
        <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16">
          <ol className="self-start border-t-2 border-[#090909]">
            {c.rows.map((r, i) => (
              <li key={r.label} className="border-b-2 border-[#090909]">
                <button
                  type="button"
                  aria-pressed={i === shown}
                  onClick={() => {
                    setPinned(true);
                    setAt(i);
                  }}
                  className={`flex w-full items-center gap-4 px-4 py-4 text-left transition-colors duration-300 md:px-5 ${i === shown ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/10"} ${ring} focus-visible:outline-[#090909]`}
                >
                  <Icon name={c.icons[i]} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-pixel text-[1.6rem] leading-none tracking-[-0.05em]">{r.label}</span>
                    <span className={`mt-1.5 block text-[14px] leading-5 ${i === shown ? "text-[#eceae3]/70" : "text-[#090909]/65"}`}>{r.note}</span>
                  </span>
                  {r.flag && <span className={`shrink-0 bg-[#f4d44d] px-2 py-1 text-[#090909] ${LABEL}`}>{c.flagTag}</span>}
                </button>
              </li>
            ))}
          </ol>
          <div
            className={`flex min-h-[380px] flex-col self-start border-2 border-[#090909] p-6 transition-colors duration-300 md:p-9 lg:sticky lg:top-28 ${row.flag ? "bg-[#090909] text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d]" : "bg-[#eceae3] shadow-[10px_10px_0_0_#090909]"}`}
            aria-live="polite"
          >
            <div className="flex items-start justify-between gap-6">
              <Icon name={c.icons[shown]} size={120} />
              <p className={`text-right opacity-60 ${LABEL}`}>
                Step {shown + 1} of {n}
                {row.flag && <span className="mt-2 block text-[#f4d44d]">{c.flagTag}</span>}
              </p>
            </div>
            <p className={`mt-auto pt-8 opacity-60 ${LABEL}`}>What Uncoil shows here</p>
            <h3 className={`mt-4 ${H3}`}>{row.label}</h3>
            <p className={`mt-5 max-w-xl opacity-75 ${BODY}`}>{c.steps[shown]}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

const FEATURE_ICON: Record<ProductFeatureSlug, IconName> = {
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

/** Which parts of the product this agent leans on: three stops the robot walks, each a way in. */
function Tools({ c }: { c: UseCaseCopy }) {
  const [at, setAt] = useState(-1);
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="tools">
      <div className={WRAP}>
        <Eyebrow on="cream">Where you&apos;d look</Eyebrow>
        <h2 id="tools" className={`mt-6 max-w-4xl ${H2}`}>Three screens do most of the work.</h2>
        <PathStrip morning stops={[1 / 6, 1 / 2, 5 / 6]} wait={2.6} onStop={setAt} className="mt-8 h-[84px] max-lg:hidden" />
        <ul className="grid border-l-2 border-t-2 border-[#090909] max-lg:mt-8 lg:grid-cols-3">
          {c.tools.map(([slug, why], i) => (
            <li key={slug} className="border-b-2 border-r-2 border-[#090909]">
              <Link href={`/product/${slug}`} className={`group flex h-full flex-col p-6 transition-colors duration-300 hover:bg-[#090909] hover:text-[#eceae3] md:p-7 lg:min-h-[17rem] ${i === at ? "bg-[#090909] text-[#eceae3]" : ""} ${ring} focus-visible:outline-[#090909]`}>
                <Icon name={FEATURE_ICON[slug]} />
                <span className="mt-auto block pt-8 font-pixel text-[1.9rem] leading-[0.95] tracking-[-0.05em]">{FEATURES[slug].name}</span>
                <span className="mt-3 block text-[15px] leading-6 opacity-75">{why}</span>
                <span className={`mt-5 flex items-center gap-2 ${LABEL}`}>
                  Open <Arrow />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/**
 * A /use-cases/<slug> page, top to bottom: which agent it is for, the failure step by step, what
 * gets recorded, the code, the three parts of the product to use, and a way in. Each section
 * answers one question a buyer has.
 */
export function UseCasePage({ slug }: { slug: UseCaseSlug }) {
  const page = useCases[slug];
  const c = USE_CASES[slug];
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <Top slug={slug} page={page} c={c} />
      <Run page={page} c={c} />
      <div className="pt-8 md:pt-12">
        <Inside eyebrow="What gets recorded" heading={c.records} items={c.signals.map(([icon, body], i) => [icon, page.signals[i].split(" — ")[0], body] as const)} />
      </div>
      <TurnOn slug={slug} />
      <Tools c={c} />
      <Closing line={c.closing} label="More use cases" next={c.next.map((s) => ({ href: `/use-cases/${s}`, title: useCases[s].title, sub: useCases[s].statement }))} />
    </div>
  );
}
