import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { models, providers, PRICES_CHECKED_LABEL } from "@/lib/tools/models";
import { VENDOR_PRICES_AS_OF } from "@/lib/tools/observability-bill";
import { toolPath, tools, type ToolEntry } from "@/lib/tools/registry";
import { AFTER_HEADLINE, BODY, H2, H3, LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";

/** One shelf per job. The line is what the visitor is trying to do. */
export const shelves: readonly { group: ToolEntry["group"]; line: string }[] = [
  { group: "Debug", line: "Find what broke" },
  { group: "Cost", line: "Know what it costs" },
  { group: "Build", line: "Check before you ship" },
  { group: "Live", line: "See what is down" },
];

/** What each part of a number rests on, so a visitor knows how far to trust it. */
export const sources: readonly { what: string; basis: string; when: string }[] = [
  { what: "Token counts", basis: "OpenAI's own tokenizer runs in the page. Other models are estimates and are labelled as estimates.", when: "Live" },
  { what: "Model prices", basis: `Public list prices for ${models.length} models from ${providers.length} providers.`, when: `Checked ${PRICES_CHECKED_LABEL}` },
  { what: "Tracing bills", basis: "Each vendor's public pricing page, compared on the same traffic.", when: `Checked ${VENDOR_PRICES_AS_OF}` },
  { what: "AI API status", basis: "Read from each provider's own status page.", when: "Every minute" },
];

/** Tools whose limit is "this is one paste, not your real traffic". */
const limitSlugs = ["agent-log-checker", "token-counter", "ai-cost-estimator", "rate-limit-calculator"] as const;

const box = "border-2 border-[#eceae3] shadow-[5px_5px_0_#eceae3]";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d]";

function ToolCard({ tool, n }: { tool: ToolEntry; n: number }) {
  return (
    <Link href={toolPath(tool.slug)} className={`group flex h-full flex-col bg-[#090909] p-5 text-[#eceae3] transition-colors hover:bg-[#eceae3] hover:text-[#090909] ${box} hover:shadow-[5px_5px_0_#f4d44d] ${ring}`}>
      <span className={`${LABEL} text-[#f4d44d] group-hover:text-[#090909]`}>{String(n).padStart(2, "0")}</span>
      <span className="mt-3 block font-pixel text-[1.5rem] leading-[0.95] tracking-[-0.05em]">{tool.name}</span>
      <span className="mt-3 block text-sm leading-6 opacity-75">{tool.blurb}</span>
      <span className={`mt-auto flex items-center gap-2 pt-5 ${LABEL}`}>Open <ArrowRight className="size-3.5" aria-hidden="true" /></span>
    </Link>
  );
}

/** Which tool fits my problem: the whole set, grouped by the job it does. */
export function ToolShelves() {
  return (
    <section id="tools" aria-labelledby="tools-title" className={`bg-[#090909] text-[#eceae3] ${SECTION}`}>
      <div className={WRAP}>
        <p className={`${LABEL} text-white/50`}>{tools.length} free tools / no sign-up</p>
        <h2 id="tools-title" className={`mt-6 ${H2}`}>Start with the problem.</h2>
        <div className={`${AFTER_HEADLINE} grid gap-12`}>
          {shelves.map(({ group, line }) => {
            const items = tools.filter((t) => t.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group} className="grid gap-6 lg:grid-cols-[minmax(0,15rem)_1fr] lg:gap-10">
                <div className="lg:border-t-2 lg:border-[#eceae3] lg:pt-4">
                  <p className={`${LABEL} text-[#f4d44d]`}>{group} / {items.length}</p>
                  <h3 className={`mt-3 ${H3}`}>{line}</h3>
                </div>
                <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                  {items.map((t) => (
                    <li key={t.slug}><ToolCard tool={t} n={tools.indexOf(t) + 1} /></li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function Stage({ label, line, hot = false }: { label: string; line: string; hot?: boolean }) {
  return (
    <div className={`flex-1 p-5 ${hot ? "border-2 border-[#f4d44d] bg-[#f4d44d] text-[#090909] shadow-[5px_5px_0_#eceae3]" : box}`}>
      <p className={LABEL}>{label}</p>
      <p className="mt-3 font-pixel text-2xl leading-[0.95] tracking-[-0.05em]">{line}</p>
    </div>
  );
}

/** Where do my pastes go: a three-step labelled path that ends inside the browser. */
export function PrivacyPath() {
  return (
    <section aria-labelledby="privacy-title" className={`bg-[#090909] text-[#eceae3] ${SECTION}`}>
      <div className={`${WRAP} grid gap-10 lg:grid-cols-[1fr_1.3fr] lg:items-center`}>
        <div>
          <p className={`${LABEL} text-white/50`}>Your data</p>
          <h2 id="privacy-title" className={`mt-6 ${H2}`}>What you paste stays put.</h2>
          <p className={`mt-6 max-w-md text-white/75 ${BODY}`}>The tools that take your text run as code in your browser tab. Nothing is uploaded and nothing is saved. Still, take API keys and personal data out before you paste into any tool.</p>
        </div>
        <ol aria-label="Where a paste goes" className="grid gap-5 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:items-stretch">
          <li className="flex"><Stage label="1 / You" line="Paste a log or a prompt" /></li>
          <li aria-hidden="true" className="flex items-center justify-center font-mono text-[#f4d44d] max-md:rotate-90 md:px-1"><ArrowRight className="size-5" /></li>
          <li className="flex"><Stage label="2 / Your browser" line="The tool's code reads it here" hot /></li>
          <li aria-hidden="true" className="flex items-center justify-center font-mono text-[#f4d44d] max-md:rotate-90 md:px-1"><ArrowRight className="size-5" /></li>
          <li className="flex"><Stage label="3 / You" line="Result on screen. Tab closed, gone." /></li>
        </ol>
      </div>
    </section>
  );
}

/** How far to trust each number: what it is based on and when it was last checked. */
export function SourceLedger() {
  return (
    <section aria-labelledby="sources-title" className={`bg-[#090909] text-[#eceae3] ${SECTION}`}>
      <div className={WRAP}>
        <p className={`${LABEL} text-white/50`}>Where the numbers come from</p>
        <h2 id="sources-title" className={`mt-6 ${H2}`}>Every figure says how old it is.</h2>
        <dl className={`${AFTER_HEADLINE} border-2 border-[#eceae3]`}>
          {sources.map((s, i) => (
            <div key={s.what} className={`grid gap-2 p-5 md:grid-cols-[12rem_1fr_13rem] md:items-baseline md:gap-8 md:px-8 md:py-6 ${i > 0 ? "border-t-2 border-[#eceae3]" : ""}`}>
              <dt className="font-pixel text-2xl leading-none tracking-[-0.05em]">{s.what}</dt>
              <dd className="text-sm leading-6 text-white/75 md:text-base">{s.basis}</dd>
              <dd className={`${LABEL} ${i === 1 ? "text-[#f4d44d]" : "text-white/60"} md:text-right`}>{s.when}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/** Where a one-off paste stops and tracking real runs starts, in each tool's own words. */
export function WhereToolsStop() {
  const rows = limitSlugs.map((slug) => tools.find((t) => t.slug === slug)).filter((t): t is ToolEntry => Boolean(t));
  return (
    <section aria-labelledby="stop-title" className={`bg-[#090909] text-[#eceae3] ${SECTION}`}>
      <div className={WRAP}>
        <p className={`${LABEL} text-white/50`}>When one paste is not enough</p>
        <h2 id="stop-title" className={`mt-6 ${H2}`}>A tool checks once. Uncoil watches every run.</h2>
        <ul className={`${AFTER_HEADLINE} grid gap-5 md:grid-cols-2`}>
          {rows.map((t) => (
            <li key={t.slug} className={`bg-[#090909] p-5 md:p-7 ${box}`}>
              <p className={`${LABEL} text-white/50`}>{t.name}</p>
              <p className="mt-4 text-base leading-7 md:text-lg md:leading-8">{t.trackLine}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
