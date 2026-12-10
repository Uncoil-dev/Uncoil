import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Icon } from "@/components/marketing/feature/feature-page";
import { PAPER } from "@/components/marketing/home/hero";
import { GRID, INK_GRID, InkMarks, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { H3, LABEL, primary } from "@/components/marketing/home/ui";
import { InShort, LegalFlow, LegalHero, LegalIndex, type LegalDoc, type LegalPoint } from "./legal-parts";
import { ReadPlayhead } from "./read-playhead";

export type LegalSection = { id: string; title: string; body: string; bullets?: readonly string[] };
export type { LegalPoint };

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const INK = { backgroundColor: "#090909" };
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2";
const SECURITY: LegalDoc = { href: "/security", label: "Security", sub: "How Uncoil protects what you send.", icon: "gate" };

/** The three legal documents; every legal page shows all three and marks the one being read. */
const DOCUMENTS = [
  { href: "/privacy", label: "Privacy policy", sub: "What we collect and why.", icon: "lock" },
  { href: "/terms", label: "Terms of service", sub: "The rules for using Uncoil.", icon: "sheet" },
  { href: "/cookie-policy", label: "Cookie policy", sub: "What we keep in your browser.", icon: "cookie" },
] as const satisfies readonly LegalDoc[];

/** Reading time at about 200 words a minute, never under one minute. */
function minutes(sections: readonly LegalSection[]) {
  const words = sections.map((s) => [s.title, s.body, ...(s.bullets ?? [])].join(" ")).join(" ").split(/\s+/).length;
  return Math.max(1, Math.round(words / 200));
}

/**
 * A legal page, built from the homepage's parts. Top to bottom: which document this is and when it
 * changed, the key points on ink, an optional diagram of where data goes, the full text on a sheet
 * beside its contents list, and a dark closing with who to ask and the other documents.
 */
export function LegalDocument({
  current,
  title,
  description,
  updated,
  summary,
  highlights,
  flow,
  sections,
  contact,
}: {
  current: (typeof DOCUMENTS)[number]["href"];
  title: string;
  description: string;
  updated: string;
  summary: string;
  highlights: readonly LegalPoint[];
  flow?: { title: string; stops: readonly LegalPoint[] };
  sections: readonly LegalSection[];
  contact?: { label: string; title: string; href: string; action: string };
}) {
  const more = [...DOCUMENTS.filter((doc) => doc.href !== current), SECURITY];
  return (
    <div className="overflow-x-clip bg-[#eceae3] text-[#090909]">
      <ReadPlayhead sections={sections} />
      <LegalHero
        title={title}
        description={description}
        updated={updated}
        facts={`${sections.length} sections · ${minutes(sections)} min read`}
        summary={summary}
        docs={DOCUMENTS}
        current={current}
      />
      <SeamBand from={PAPER} to={INK} kind="stairs" seed={4} />
      <InShort points={highlights} edges={flow ? "top" : "both"} />
      {flow ? <LegalFlow title={flow.title} stops={flow.stops} /> : null}
      <SeamBand from={INK} to={GRID} kind="dissolve" seed={12} />

      <PaperGround marks="clauses">
        <div className={`${WRAP} grid gap-8 py-14 md:py-20 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-16`}>
          <aside className="lg:sticky lg:top-32 lg:self-start">
            <LegalIndex items={sections} />
          </aside>
          <article aria-labelledby="full-text" className="min-w-0 border-2 border-[#090909] bg-[#eceae3] shadow-[10px_10px_0_0_#090909]">
            <header className="flex flex-wrap items-baseline justify-between gap-3 border-b-2 border-[#090909] px-6 py-5 md:px-12 md:py-7">
              <h2 id="full-text" className="font-pixel text-[clamp(1.9rem,3vw,2.75rem)] leading-none tracking-[-0.05em]">The full text</h2>
              <p className={`text-[#090909]/60 ${LABEL}`}>Updated {updated}</p>
            </header>
            {sections.map((section, index) => (
              <section key={section.id} id={section.id} aria-labelledby={`${section.id}-title`} className={`scroll-mt-32 px-6 py-9 md:px-12 md:py-11 ${index ? "border-t border-[#090909]/20" : ""}`}>
                <div className="max-w-[44rem]">
                  <p className={`text-[#090909]/55 ${LABEL}`}>Section {index + 1}</p>
                  <h3 id={`${section.id}-title`} className="mt-3 font-pixel text-[clamp(1.7rem,2.6vw,2.35rem)] leading-[0.95] tracking-[-0.05em]">{section.title}</h3>
                  <p className="mt-5 text-[17px] leading-8 text-[#090909]/80">{section.body}</p>
                  {section.bullets?.length ? (
                    <ul className="mt-5 space-y-3">
                      {section.bullets.map((item) => (
                        <li key={item} className="flex gap-3 text-base leading-7 text-[#090909]/80">
                          <span className="mt-[11px] size-1.5 shrink-0 bg-[#090909]" aria-hidden="true" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </section>
            ))}
          </article>
        </div>
      </PaperGround>

      <SeamBand from={GRID} to={INK_GRID} kind="scan" seed={6} />
      <section className="relative isolate text-[#eceae3]" style={INK_GRID} aria-labelledby="legal-close">
        <InkMarks marks="legalClose" />
        <div className={`${WRAP} grid gap-12 py-14 md:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start lg:gap-20`}>
          <div>
            <h2 id="legal-close" className={H3}>{contact?.title ?? "Questions?"}</h2>
            {contact ? (
              <>
                <p className={`mt-6 text-[#eceae3]/60 ${LABEL}`}>{contact.label}</p>
                <a href={contact.href} className={`mt-4 ${primary("ink")}`}>
                  {contact.action} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </a>
              </>
            ) : null}
          </div>
          <nav aria-label="More to read">
            <p className={`text-[#eceae3]/60 ${LABEL}`}>More to read</p>
            <ul className="mt-4 border-t-2 border-[#eceae3]/25">
              {more.map((doc) => (
                <li key={doc.href} className="border-b-2 border-[#eceae3]/25">
                  <Link href={doc.href} className={`group flex items-center gap-5 px-1 py-5 transition-colors duration-200 hover:bg-[#eceae3]/[0.06] ${ring} focus-visible:outline-[#f4d44d]`}>
                    <Icon name={doc.icon} size={40} />
                    <span className="min-w-0">
                      <span className="block font-pixel text-[1.6rem] leading-none tracking-[-0.05em]">{doc.label}</span>
                      <span className="mt-2 block text-[15px] text-[#eceae3]/65">{doc.sub}</span>
                    </span>
                    <ArrowRight className="ml-auto size-4 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </section>
    </div>
  );
}
