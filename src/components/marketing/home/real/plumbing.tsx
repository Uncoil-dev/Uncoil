import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Eyebrow } from "../eyebrow";
import { TOOL_LINKS } from "../links";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, H2, H3, LABEL, SECTION, WRAP } from "../ui";

const IN = [
  { title: "Model calls", names: ["OpenAI", "Anthropic"] },
  { title: "Frameworks", names: ["LangChain", "LangGraph", "Vercel AI SDK"] },
  { title: "Anything else", names: ["OpenTelemetry", "HTTP"] },
] as const;

const OUT = [
  { label: "See", items: ["Traces", "Costs", "Topics"] },
  { label: "Catch", items: ["Alerts", "Error groups", "Spend Guard"] },
  { label: "Fix", items: ["Ask AI", "Compare"] },
] as const;

function Arrow() {
  return (
    <div aria-hidden="true" className="flex items-center justify-center py-1 lg:py-0">
      <svg viewBox="0 0 24 24" shapeRendering="crispEdges" className="size-8 rotate-90 lg:rotate-0"><path d="M0 11h18V8h2v2h2v2h2v2h-2v2h-2v2h-2v-3H0z" fill="#090909" /></svg>
    </div>
  );
}

/** How a run gets in and what it becomes: the three stops from your agent to the dashboard. */
export function Plumbing() {
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="plumbing-title">
      <div className={WRAP}>
        <Eyebrow n="02" on="cream">How it fits</Eyebrow>
        <div className={`${AFTER_EYEBROW} flex flex-col justify-between gap-6 md:flex-row md:items-end`}>
          <h2 id="plumbing-title" className={`max-w-[12ch] ${H2}`}>Every run, one place.</h2>
          <p className={`max-w-md text-black/75 ${BODY}`}>One call at startup. After that, each step your agent takes shows up as a line you can open.</p>
        </div>
        <div className={`${AFTER_HEADLINE} grid items-stretch lg:grid-cols-[1fr_3rem_1fr_3rem_1.15fr]`}>
          <div className="border-2 border-[#090909]">
            <p className={`border-b-2 border-[#090909] p-4 ${LABEL}`}>Your agent</p>
            {IN.map((g) => (
              <div key={g.title} className="border-b border-black/25 p-4 last:border-b-0">
                <p className="text-lg">{g.title}</p>
                <p className="mt-3 flex flex-wrap gap-2">
                  {g.names.map((n) => <Link key={n} href={TOOL_LINKS[n]} className={`border border-black px-2 py-1.5 hover:bg-black hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>{n}</Link>)}
                </p>
              </div>
            ))}
          </div>
          <Arrow />
          <div className="flex flex-col border-2 border-[#090909]">
            <p className={`border-b-2 border-[#090909] p-4 ${LABEL}`}>One line of setup</p>
            <div className="flex flex-1 flex-col justify-center gap-5 p-4">
              <p className={H3}>init()</p>
              <p className="text-base leading-7 text-black/75">The TypeScript and Python SDKs trace the model calls for you. Other tools send spans over HTTP with your project key.</p>
              <p className={`flex flex-wrap gap-2 ${LABEL}`}><span className="bg-[#090909] px-2 py-1.5 text-[#eceae3]">@uncoil.dev/sdk</span><span className="bg-[#090909] px-2 py-1.5 text-[#eceae3]">uncoil-sdk</span></p>
            </div>
          </div>
          <Arrow />
          <div className="border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d,8px_8px_0_2px_#090909]">
            <p className={`border-b border-[#eceae3]/25 p-4 ${LABEL}`}><span className="mr-2 inline-block size-2 bg-[#f4d44d]" aria-hidden="true" />Uncoil dashboard</p>
            {OUT.map((g) => (
              <div key={g.label} className="border-b border-[#eceae3]/15 p-4 last:border-b-0">
                <p className={`text-[#f4d44d] ${LABEL}`}>{g.label}</p>
                <p className="mt-3 flex flex-wrap gap-2">{g.items.map((n) => <span key={n} className={`border border-[#eceae3]/60 px-2 py-1.5 ${LABEL}`}>{n}</span>)}</p>
              </div>
            ))}
          </div>
        </div>
        <Link href="/integrations" className={`mt-8 inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>Every integration <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
      </div>
    </section>
  );
}
