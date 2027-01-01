import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { PRICES_CHECKED_LABEL } from "@/lib/tools/models";
import { VENDOR_PRICES_AS_OF } from "@/lib/tools/observability-bill";
import { toolPath, tools, type ToolEntry } from "@/lib/tools/registry";
import { NewsletterCapture } from "@/components/marketing/newsletter-capture";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { BODY, H2, LABEL, SECTION, WRAP, primary } from "@/components/marketing/home/ui";
import { toolIcon } from "./tool-icons";
import { RiseOnce, ToolShelf, type Tile } from "./tools-motion";

/** One shelf per job. The line is what the visitor is trying to do. */
export const shelves: readonly { group: ToolEntry["group"]; line: string }[] = [
  { group: "Debug", line: "Find what broke" },
  { group: "Cost", line: "Know what it costs" },
  { group: "Build", line: "Check before you ship" },
  { group: "Live", line: "See what is down" },
];

/** What each part of a number rests on, so a visitor knows how far to trust it. */
export const sources: readonly { what: string; basis: string; when: string }[] = [
  { what: "Stays in your tab", basis: "Tools that read your paste run as code in this browser tab. Nothing is sent unless you choose to keep a run.", when: "Every tool" },
  { what: "No sign-up", basis: "Open a tool and use it. No account and no email needed.", when: "Free" },
  { what: "Dated prices", basis: "Public list prices, and each vendor's own pricing page for tracing bills.", when: `Checked ${PRICES_CHECKED_LABEL}` },
  { what: "Live status", basis: "Read from each AI provider's own status page.", when: "Every minute" },
];

/** Tools whose limit is "this is one paste, not your real traffic". */
const limitSlugs = ["agent-log-checker", "token-counter", "rate-limit-calculator"] as const;

/** A real Uncoil screen for each shelf: the part of the product that does that job on every run. */
const SCREENS: Record<ToolEntry["group"], { src: string; w: number; h: number; alt: string; name: string }> = {
  Debug: { src: "/images/product-screens/tracing-4.webp", w: 2000, h: 985, alt: "Uncoil Tracing page listing agent runs with failed runs marked", name: "Tracing" },
  Cost: { src: "/images/product-screens/costs-3.webp", w: 2000, h: 1101, alt: "Uncoil Costs page with spend per model and per day", name: "Costs" },
  Build: { src: "/images/product-screens/trace-4.webp", w: 2000, h: 958, alt: "Uncoil trace view showing every step of one agent run", name: "Trace view" },
  Live: { src: "/images/product-screens/alerts-3.webp", w: 2000, h: 952, alt: "Uncoil Alerts page with failure, speed and cost alerts", name: "Alerts" },
};

export function tilesFor(list: readonly ToolEntry[]): Tile[] {
  return list.map((t) => ({ slug: t.slug, href: toolPath(t.slug), name: t.name, blurb: t.blurb, group: t.group, icon: toolIcon(t) }));
}

/** Hub top: which tool solves my problem. The headline, then every tool on one shelf. */
export function ToolsHero() {
  const ordered = shelves.flatMap((s) => tools.filter((t) => t.group === s.group));
  const counts = shelves.map((s) => ({ ...s, count: tools.filter((t) => t.group === s.group).length })).filter((s) => s.count > 0);
  return (
    <section id="tools" aria-labelledby="tools-title" className="relative px-5 pb-14 pt-14 md:px-10 md:pb-20 md:pt-20">
      <div className={WRAP}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-end lg:gap-12">
          <h1 id="tools-title" className="max-w-[14ch] font-pixel text-[clamp(2.8rem,6.4vw,6rem)] normal-case leading-[0.88] tracking-[-0.07em]">
            Free tools for agent builders<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
          </h1>
          <p className={`text-[#090909]/75 ${BODY}`}>
            Debug a log, count tokens, compare prices, check a prompt, fix JSON. {tools.length} tools, no sign-up. What you paste stays in your browser unless you choose to keep a run.
          </p>
        </div>
        <div className="mt-10 md:mt-14">
          <ToolShelf shelves={counts} tiles={tilesFor(ordered)} />
        </div>
      </div>
    </section>
  );
}

/** Where does my paste go: four plain facts on a dark band, each with how old it is. */
export function ToolFacts({ compact = false }: { compact?: boolean }) {
  return (
    <section aria-labelledby="facts-title" className={`relative isolate overflow-hidden bg-[#090909] text-[#eceae3] ${compact ? "px-5 py-12 md:px-10 md:py-14" : SECTION}`}>
      <DarkField edges={compact ? "bottom" : "both"} />
      <div className={`relative ${WRAP}`}>
        <h2 id="facts-title" className={compact ? "font-pixel text-[clamp(1.8rem,3vw,2.6rem)] leading-[0.92] tracking-[-0.06em]" : H2}>What you paste stays put.</h2>
        <dl className="mt-8 grid border-2 border-[#eceae3]/80 sm:grid-cols-2 lg:grid-cols-4 md:mt-10">
          {sources.map((s, i) => (
            <div key={s.what} className={`flex flex-col gap-3 p-5 md:p-7 ${i ? "border-t-2 border-[#eceae3]/25 sm:border-t-0" : ""} ${i % 2 ? "sm:border-l-2 sm:border-[#eceae3]/25" : ""} ${i > 1 ? "sm:border-t-2 lg:border-t-0" : ""} ${i === 2 ? "lg:border-l-2 lg:border-[#eceae3]/25" : ""}`}>
              <dt className="font-pixel text-[1.6rem] leading-none tracking-[-0.05em] md:text-[2rem]">{s.what}</dt>
              <dd className="text-sm leading-6 text-[#eceae3]/70">{s.basis}</dd>
              <dd className={`mt-auto ${LABEL} ${i === 2 ? "text-[#f4d44d]" : "text-[#eceae3]/55"}`}>{s.when}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-5 max-w-3xl text-sm leading-6 text-[#eceae3]/60">
          OpenAI token counts use the real tokenizer; other models are labelled estimates. Tracing bills checked {VENDOR_PRICES_AS_OF}. Still, take API keys and personal data out before you paste into any tool.
        </p>
      </div>
    </section>
  );
}

/**
 * Why Uncoil after a tool: what one paste can tell you on the left, a real Uncoil screen doing the
 * same job on every run on the right, set on a night panel and rising once into view.
 */
export function OnceVsAlways({ tool }: { tool?: ToolEntry }) {
  const rows = tool ? [tool] : limitSlugs.map((slug) => tools.find((t) => t.slug === slug)).filter((t): t is ToolEntry => Boolean(t));
  const shot = SCREENS[tool?.group ?? "Debug"];
  return (
    <section aria-labelledby="once-title" className={`relative ${SECTION}`}>
      <div className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-center lg:gap-14`}>
        <div>
          <h2 id="once-title" className={H2}>A tool checks once. Uncoil watches every run.</h2>
          <dl className="mt-8 border-t-2 border-[#090909] md:mt-10">
            {rows.map((t) => (
              <div key={t.slug} className="grid gap-1 border-b border-[#090909]/25 py-4 md:grid-cols-[9rem_1fr] md:gap-6">
                <dt className={`${LABEL} pt-1 text-[#090909]/60`}>{t.name}</dt>
                <dd className="text-base leading-7 text-[#090909]/85">{t.trackLine}</dd>
              </div>
            ))}
          </dl>
          <Link href={appHref("/sign-up")} className={`mt-8 w-full sm:w-auto ${primary("cream")}`}>
            Track every run free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </div>
        <div className="relative isolate overflow-hidden bg-[#090909] px-5 pb-0 pt-6 text-[#eceae3] md:px-8 md:pt-8">
          <DarkField edges="top" />
          <span aria-hidden="true" className="absolute left-3 top-3 size-3 border-l-2 border-t-2 border-[#eceae3]/40" />
          <span aria-hidden="true" className="absolute right-3 top-3 size-3 border-r-2 border-t-2 border-[#eceae3]/40" />
          <p className={`relative ${LABEL} text-[#eceae3]/60`}>Uncoil {shot.name}, every run</p>
          <RiseOnce className="relative mt-5 translate-y-0">
            <div className="border-2 border-[#090909] shadow-[8px_8px_0_0_#f4d44d] md:shadow-[12px_12px_0_0_#f4d44d]">
              <Image src={shot.src} alt={shot.alt} width={shot.w} height={shot.h} unoptimized className="block h-auto w-full" />
            </div>
          </RiseOnce>
          <div className="h-8 md:h-10" />
        </div>
      </div>
    </section>
  );
}

/** Get new tools: a small signup on paper, with a way back to the full shelf on tool pages. */
export function ToolLetter({ source, back = false }: { source: string; back?: boolean }) {
  return (
    <section aria-labelledby="letter-title" className="relative px-5 pb-16 pt-6 md:px-10 md:pb-24 md:pt-8">
      <div className={`${WRAP} grid gap-6 border-2 border-[#090909] bg-[#eceae3] p-6 shadow-[6px_6px_0_0_#090909] md:grid-cols-[1.3fr_1fr] md:items-center md:gap-10 md:p-10`}>
        <div>
          <h2 id="letter-title" className="text-balance font-pixel text-[clamp(1.8rem,3.2vw,2.75rem)] leading-[0.95] tracking-[-0.06em]">Get new tools when they land.</h2>
          <p className="mt-3 max-w-md text-sm leading-6 text-[#090909]/70">One short email per new tool or cost guide. No spam, unsubscribe any time.</p>
          {back && (
            <Link href="/tools" className="mt-5 inline-flex min-h-11 items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] underline decoration-[#090909]/30 underline-offset-4 hover:decoration-[#090909] focus-visible:outline-2 focus-visible:outline-[#090909]">
              See all {tools.length} free tools <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
        <div>
          <NewsletterCapture inverse source={source} />
          <p className={`mt-3 ${LABEL} text-[#090909]/50`}>We use your email only for this letter.</p>
        </div>
      </div>
    </section>
  );
}
