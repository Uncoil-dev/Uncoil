import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { answers } from "@/lib/answers";
import { PaperGround, GRID_RICH } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { PageIcon } from "@/components/marketing/chrome/page-icon";
import { BODY, H2, WRAP, primary } from "@/components/marketing/home/ui";
import { AnswerIndex } from "./answer-index";
import { answerFormats } from "./answer-data";

/** The yellow full stop with a hard ink shadow that ends every pixel headline on the site. */
export function Stop({ mark = "." }: { mark?: string }) {
  return <span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">{mark}</span>;
}

/** The hub's top: the headline and a way in on the left, every question as a searchable ruled index on the right. */
export function AnswersTop() {
  const items = answers.map((a) => ({ slug: a.slug, question: a.question, formats: answerFormats(a).join(" · ") }));
  return (
    <PaperGround marks="askIndex" rich>
      <section className="px-5 pb-16 pt-14 md:px-10 md:pb-20 md:pt-20" aria-labelledby="answers-title">
        <div className={`${WRAP} grid gap-12 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-16`}>
          <div className="lg:pt-2">
            <h1 id="answers-title" className="max-w-[9ch] font-pixel text-[clamp(3rem,6.4vw,6.5rem)] normal-case leading-[0.88] tracking-[-0.07em]">
              Questions, answered<Stop />
            </h1>
            <p className={`mt-6 max-w-[30rem] text-[#090909]/75 ${BODY}`}>
              What teams ask when an AI agent breaks, costs too much or can&apos;t be explained. Each answer starts short and ends at the screen or doc that proves it.
            </p>
            <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
              <Link href="/docs/quickstart" className={`w-full sm:w-auto ${primary("cream")}`}>
                Send your first trace <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
              <Link href="/blog/ai-agent-observability-complete-guide" className="inline-flex min-h-11 items-center px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]/75 underline decoration-[#090909]/30 underline-offset-4 hover:text-[#090909]">
                Or read the long guide
              </Link>
            </div>
          </div>
          <AnswerIndex items={items} />
        </div>
      </section>
    </PaperGround>
  );
}

const PATHS = [
  { href: "/docs", name: "Docs", line: "Setup, SDKs and reference.", menu: "Developers", icon: 0 },
  { href: "/blog/ai-agent-observability-complete-guide", name: "The guide", line: "The whole topic in one long read.", menu: "Company", icon: 0 },
  { href: "/product/trace-viewer", name: "Trace viewer", line: "What a traced run looks like.", menu: "Product", icon: 0 },
  { href: "/contact", name: "Ask us", line: "Send the question. We answer it, and add it here.", menu: "Company", icon: 5 },
] as const;

/** Where to go when the question is not on the list: four labelled ways out, on the dark ground. */
export function NotListed() {
  return (
    <>
      <SeamBand from={GRID_RICH} to={{ backgroundColor: "#090909" }} kind="dissolve" seed={7} />
      <section className="relative isolate bg-[#090909] px-5 pb-20 pt-10 text-[#eceae3] md:px-10 md:pb-28 md:pt-14" aria-labelledby="not-listed">
        <DarkField edges="bottom" />
        <div className={`${WRAP} relative grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-end lg:gap-16`}>
          <div>
            <h2 id="not-listed" className={H2}>Not on the list<Stop mark="?" /></h2>
            <p className={`mt-6 max-w-[26rem] text-[#eceae3]/75 ${BODY}`}>Go one level deeper, or send us the question.</p>
          </div>
          <ul className="grid border-l-2 border-t-2 border-[#eceae3]/80 sm:grid-cols-2">
            {PATHS.map((p) => (
              <li key={p.href} className="border-b-2 border-r-2 border-[#eceae3]/80">
                <Link href={p.href} className="group flex h-full min-h-36 flex-col justify-between gap-6 p-6 transition-colors duration-200 hover:bg-[#eceae3] hover:text-[#090909] focus-visible:bg-[#eceae3] focus-visible:text-[#090909] focus-visible:outline-none">
                  <span className="flex items-center justify-between">
                    <PageIcon menu={p.menu} index={p.icon} />
                    <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true" />
                  </span>
                  <span>
                    <span className="block font-mono text-xs font-medium uppercase tracking-[0.14em]">{p.name}</span>
                    <span className="mt-2 block text-[15px] leading-6 opacity-75">{p.line}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}
