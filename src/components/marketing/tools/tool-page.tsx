import { appHref } from "@/lib/app-links";
import Link from "next/link";
import type { ReactNode } from "react";
import { breadcrumbJsonLd, jsonLdString } from "@/lib/seo";
import { NewsletterPanel } from "@/components/marketing/newsletter-panel";
import { getTool, toolPath, tools } from "@/lib/tools/registry";

export type Faq = { q: string; a: string };
export type Step = { title: string; body: string };

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-white/50">{children}</p>;
}

const box = "border-2 border-[#eceae3] shadow-[6px_6px_0_#eceae3]";
const flip = "transition-colors hover:bg-[#eceae3] hover:text-[#090909]";

/** Shared frame for every free tool page: a short header, the tool up front, notes, how-to, FAQ, related tools and the Uncoil prompt. */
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
  /** Large headline in the dark header. */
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
  const related = tools.filter((t) => t.slug !== slug).slice(0, 4);
  const schema = [
    breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Free tools", path: "/tools" }, { name: tool.name, path }]),
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
  ];
  return (
    <div className="overflow-x-clip bg-[#090909] text-[#eceae3]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(schema) }} />

      <header className="mx-auto max-w-[1320px] px-5 pb-8 pt-10 md:px-10 md:pb-10 md:pt-14">
        <nav aria-label="Breadcrumb" className="font-mono text-[10px] uppercase tracking-[0.18em] text-white/50">
          <Link href="/tools" className="hover:text-[#f4d44d]">Free tools</Link>
          <span aria-hidden className="mx-2">/</span>
          <span className="text-[#f4d44d]">{tool.group}</span>
        </nav>
        <div className="mt-5 grid gap-5 lg:grid-cols-[1.2fr_1fr] lg:items-end lg:gap-12">
          <h1 className="max-w-3xl text-balance font-pixel text-[clamp(2.2rem,4.8vw,4rem)] leading-[0.92] tracking-[-0.06em]">{title}</h1>
          <p className="max-w-xl text-base leading-7 text-white/75">{lede}</p>
        </div>
      </header>

      <section id="tool" aria-label={toolTitle} className="scroll-mt-20 px-5 pb-16 md:px-10 md:pb-24">
        <div className="mx-auto max-w-[1320px]">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <Eyebrow>{toolEyebrow}</Eyebrow>
            <p className="font-pixel text-xl tracking-[-0.05em] text-[#eceae3] md:text-2xl">{toolTitle}</p>
          </div>
          <div className={`mt-4 bg-[#eceae3] p-4 text-black md:p-8 border-2 border-[#eceae3] shadow-[8px_8px_0_#f4d44d]`}>{children}</div>
          {notes ? <div className="mt-10 max-w-3xl border-l-2 border-[#f4d44d] pl-5 text-sm leading-6 text-white/70">{notes}</div> : null}
        </div>
      </section>

      <section className="border-t-2 border-[#eceae3]/20 px-5 py-16 md:px-10 md:py-24">
        <div className="mx-auto grid max-w-[1320px] gap-14 lg:grid-cols-[1fr_1.15fr]">
          <div>
            <Eyebrow>How it works</Eyebrow>
            <h2 className="mt-4 font-pixel text-[clamp(2rem,4vw,3.2rem)] leading-[0.95] tracking-[-0.06em]">Three steps, no sign-up.</h2>
            <ol className="mt-8 space-y-4">
              {steps.map((s, i) => (
                <li key={s.title} className={`group grid grid-cols-[3rem_1fr] gap-4 p-5 ${box} ${flip}`}>
                  <span className="font-pixel text-4xl leading-none tracking-[-0.05em] text-[#f4d44d] group-hover:text-inherit">{String(i + 1).padStart(2, "0")}</span>
                  <div>
                    <p className="font-medium">{s.title}</p>
                    <p className="mt-1 text-sm leading-6 opacity-70">{s.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <Eyebrow>Questions people ask</Eyebrow>
            <div className="mt-4 space-y-3">
              {faqs.map((f) => (
                <details key={f.q} className="group border-2 border-[#eceae3]/40 open:border-[#eceae3] open:bg-[#eceae3] open:text-[#090909]">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 font-medium">{f.q}<span aria-hidden className="font-mono text-lg group-open:hidden">+</span><span aria-hidden className="hidden font-mono text-lg group-open:inline">&minus;</span></summary>
                  <p className="max-w-xl px-5 pb-5 text-sm leading-6 opacity-75">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="border-t-2 border-[#eceae3]/20 px-5 py-16 md:px-10 md:py-24">
        <div className="mx-auto max-w-[1320px]">
          <aside aria-label="Track this with Uncoil" className="grid gap-6 border-2 border-[#eceae3] bg-[#090909] p-6 shadow-[8px_8px_0_#f4d44d] md:grid-cols-[1.5fr_auto] md:items-center md:p-10">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#f4d44d]">From one check to every run</p>
              <p className="mt-3 max-w-2xl text-balance text-lg leading-7 md:text-xl">{tool.trackLine}</p>
            </div>
            <Link href={appHref("/sign-up")} className="inline-flex min-h-12 items-center justify-center bg-[#f4d44d] px-6 py-4 font-mono text-[11px] uppercase tracking-[0.14em] text-black transition-colors hover:bg-[#eceae3]">
              Track this automatically with Uncoil
            </Link>
          </aside>

          <div className="mt-16">
            <Eyebrow>More free tools</Eyebrow>
            <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {related.map((t) => (
                <li key={t.slug}>
                  <Link href={toolPath(t.slug)} className={`block h-full border-2 border-[#eceae3] p-5 ${flip}`}>
                    <span className="font-medium">{t.name}</span>
                    <span className="mt-2 block text-xs leading-5 opacity-65">{t.blurb}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="mt-6 font-mono text-[11px] uppercase tracking-[0.14em]"><Link className="underline decoration-[#f4d44d] decoration-2 underline-offset-4 hover:text-[#f4d44d]" href="/tools">See all {tools.length} free tools</Link></p>
          </div>

          <div className="[&>aside]:mt-16 [&>aside]:border-2 [&>aside]:border-[#eceae3]/40"><NewsletterPanel source={`tool-${slug}`} heading="Get new tools and cost guides when they land." /></div>
        </div>
      </section>
    </div>
  );
}
