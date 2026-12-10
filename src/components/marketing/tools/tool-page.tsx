import Link from "next/link";
import type { ReactNode } from "react";
import { breadcrumbJsonLd, jsonLdString } from "@/lib/seo";
import { getTool, toolPath, tools } from "@/lib/tools/registry";
import { GRID, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";
import { OnceVsAlways, ToolFacts, ToolLetter, tilesFor } from "./tools-hub";
import { ToolTile } from "./tools-motion";

export type Faq = { q: string; a: string };
export type Step = { title: string; body: string };

const INK = { backgroundColor: "#090909" };

/**
 * Shared frame for every free tool page. A short paper header, then the tool itself as the
 * picture on a night panel with a yellow hard shadow, the privacy facts, how-to and questions on
 * paper, where a tool stops and Uncoil carries on, and finally more tools and the letter.
 */
export function ToolPage({
  slug,
  title,
  lede,
  toolEyebrow,
  toolTitle,
  steps,
  faqs,
  children,
  notes,
}: {
  slug: string;
  /** Large headline at the top of the page. */
  title: string;
  lede: string;
  toolEyebrow: string;
  toolTitle: string;
  steps: Step[];
  faqs: Faq[];
  children: ReactNode;
  /** Short honest caveats shown under the tool, for example how a number was produced. */
  notes?: ReactNode;
}) {
  const tool = getTool(slug);
  const path = toolPath(slug);
  const sameShelf = tools.filter((t) => t.slug !== slug && t.group === tool.group);
  const related = [...sameShelf, ...tools.filter((t) => t.slug !== slug && t.group !== tool.group)].slice(0, 4);
  const schema = [
    breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Free tools", path: "/tools" }, { name: tool.name, path }]),
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
  ];
  return (
    <div className="overflow-x-clip bg-[#090909] text-[#090909]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }} />

      <PaperGround marks="toolsShelf">
        <header className="px-5 pb-6 pt-10 md:px-10 md:pb-8 md:pt-14">
          <div className={WRAP}>
            <nav aria-label="Breadcrumb" className={`${LABEL} text-[#090909]/55`}>
              <Link href="/tools" className="underline-offset-4 hover:text-[#090909] hover:underline">Free tools</Link>
              <span aria-hidden className="mx-2">/</span>
              <span className="text-[#090909]">{tool.group}</span>
            </nav>
            <div className="mt-5 grid gap-5 lg:grid-cols-[1.2fr_1fr] lg:items-end lg:gap-12">
              <h1 className="max-w-3xl text-balance font-pixel normal-case text-[clamp(2.4rem,5vw,4.5rem)] leading-[0.9] tracking-[-0.065em]">{title}</h1>
              <div>
                <p className="max-w-xl text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">{lede}</p>
                <p className={`mt-4 ${LABEL} text-[#090909]/55`}>{toolEyebrow}</p>
              </div>
            </div>
          </div>
        </header>
      </PaperGround>
      <SeamBand from={GRID} to={INK} kind="dissolve" seed={3} />

      <section id="tool" aria-label={toolTitle} className="relative isolate scroll-mt-20 bg-[#090909] px-5 pb-12 pt-4 text-[#eceae3] md:px-10 md:pb-16 md:pt-6">
        <DarkField edges="top" />
        <div className={`relative ${WRAP}`}>
          <p className="font-pixel text-[clamp(1.6rem,2.6vw,2.25rem)] leading-[0.95] tracking-[-0.05em]">{toolTitle}</p>
          <div className="mt-5 border-2 border-[#eceae3] bg-[#eceae3] p-4 text-black shadow-[8px_8px_0_#f4d44d] md:p-8 md:shadow-[12px_12px_0_#f4d44d]">{children}</div>
          {notes ? <div className="mt-10 max-w-3xl border-l-2 border-[#f4d44d] pl-5 text-sm leading-6 text-[#eceae3]/70">{notes}</div> : null}
        </div>
      </section>
      <ToolFacts compact />
      <SeamBand from={INK} to={GRID} kind="stairs" seed={8} />

      <PaperGround marks="toolsBench">
        <section aria-labelledby="how-title" className={`relative ${SECTION}`}>
          <div className={`${WRAP} grid gap-12 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16`}>
            <div>
              <p className={`${LABEL} text-[#090909]/60`}>How it works</p>
              <h2 id="how-title" className="mt-4 font-pixel text-[clamp(2rem,4vw,3.25rem)] leading-[0.92] tracking-[-0.06em]">Three steps, no sign-up.</h2>
              <ol className="mt-8 border-t-2 border-[#090909]">
                {steps.map((s, i) => (
                  <li key={s.title} className="grid grid-cols-[2.5rem_1fr] gap-3 border-b border-[#090909]/25 py-5">
                    <span className={`${LABEL} pt-1 text-[#090909]/60`}>Step {i + 1}</span>
                    <div>
                      <p className="font-medium">{s.title}</p>
                      <p className="mt-1 text-sm leading-6 text-[#090909]/70">{s.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <div>
              <p className={`${LABEL} text-[#090909]/60`}>Questions people ask</p>
              <div className="mt-4 space-y-3">
                {faqs.map((f) => (
                  <details key={f.q} className="group border-2 border-[#090909] bg-[#eceae3] open:bg-[#090909] open:text-[#eceae3]">
                    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">
                      {f.q}
                      <span aria-hidden className="font-mono text-lg group-open:hidden">+</span>
                      <span aria-hidden className="hidden font-mono text-lg text-[#f4d44d] group-open:inline">&minus;</span>
                    </summary>
                    <p className="max-w-xl px-5 pb-5 text-sm leading-6 opacity-80">{f.a}</p>
                  </details>
                ))}
              </div>
            </div>
          </div>
        </section>
      </PaperGround>

      <PaperGround marks="toolsOnce">
        <OnceVsAlways tool={tool} />
      </PaperGround>

      <PaperGround marks="toolsMail">
        <section aria-labelledby="more-title" className="relative px-5 pt-6 md:px-10 md:pt-8">
          <div className={WRAP}>
            <h2 id="more-title" className={`${LABEL} text-[#090909]/60`}>More free tools</h2>
            <ul className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
              {tilesFor(related).map((t) => (
                <li key={t.slug}><ToolTile tile={t} /></li>
              ))}
            </ul>
          </div>
        </section>
        <ToolLetter source={`tool-${slug}`} back />
      </PaperGround>
      <SeamBand from={GRID} to={INK_GRID} kind="scan" seed={6} />
    </div>
  );
}
