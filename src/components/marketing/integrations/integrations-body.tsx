import Link from "next/link";
import { integrationPages } from "@/lib/seo-pages";
import { frameworkSetups } from "@/lib/framework-setups";
import { integrations } from "@/lib/integrations-list";
import { AdapterPicker } from "./adapter-picker";
import { CodeTabs } from "@/components/marketing/company/code-tabs";
import { FrameworkSwitcher } from "@/components/marketing/company/framework-switcher";
import { AskTheRobot } from "@/components/marketing/pricing/pricing-questions";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";

const WRAP = "mx-auto w-full max-w-[1280px]";
const PAD = "px-5 py-16 md:px-10 md:py-24";

export const integrationFaqs = [
  { q: "Which AI agent frameworks does Uncoil work with?", a: "Anything that speaks OpenTelemetry works through the OTLP endpoint. LangChain, CrewAI, LlamaIndex, AutoGen, Mastra, Pydantic AI, Agno and the OpenAI Agents SDK are covered through the Python and TypeScript SDKs or OTel instrumentation." },
  { q: "Do I need to change my agent code to trace it?", a: "Usually a few lines: install the SDK, set a project key and wrap the client or add the OTel exporter. Provider calls such as OpenAI and Anthropic record model, latency, tokens and cost automatically." },
  { q: "Can I send traces from an OpenTelemetry setup I already have?", a: "Yes. Point an OTLP HTTP JSON exporter at Uncoil with your project key. See the ingest reference in the docs for the endpoint and headers." },
  { q: "Does Uncoil send alerts to Slack?", a: "Yes. Project alerts can post failures and threshold breaches to a validated Slack webhook." },
  { q: "What if my tool is not listed?", a: "If it can export OpenTelemetry spans it already works. Otherwise use the contact page to request an adapter." },
] as const;

const steps = [
  ["Point", "Set the OTLP endpoint and your project key. Nothing else is required."],
  ["Run", "Use any OTel-instrumented library, wrap your agent with the TypeScript or Python SDK, or post spans over plain HTTP."],
  ["Read", "Spans arrive as one trace per run, with cost, tokens and failures attached."],
] as const;

function Eyebrow({ children, on = "ink" }: { children: string; on?: "ink" | "cream" }) {
  return (
    <p className={`flex items-center gap-3 ${LABEL}`}>
      <span className={`size-2 ${on === "ink" ? "bg-[#f4d44d]" : "bg-[#090909]"}`} aria-hidden="true" />
      {children}
    </p>
  );
}

/** Which of my tools work? Every adapter, filterable by what it is. */
export function AdapterSection() {
  return (
    <section className={`bg-[#090909] text-[#eceae3] ${PAD}`} aria-labelledby="adapters">
      <div className={WRAP}>
        <Eyebrow>{`${integrations.length} adapters`}</Eyebrow>
        <h2 id="adapters" className={`mt-6 max-w-4xl ${H2}`}>Find your stack.</h2>
        <div className="mt-10 md:mt-12"><AdapterPicker integrations={integrations} /></div>
      </div>
    </section>
  );
}

/** How long until I see a trace? The framework guides, each a five-minute setup. */
export function GuideSection() {
  const featured = new Set<string>(frameworkSetups.map((f) => f.slug));
  const more = integrationPages.filter((p) => !featured.has(p.slug));
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${PAD}`} aria-labelledby="guides">
      <div className={WRAP}>
        <Eyebrow on="cream">Setup guides</Eyebrow>
        <h2 id="guides" className={`mt-6 max-w-4xl ${H2}`}>Five minutes to a first trace.</h2>
        <p className={`mt-5 max-w-xl text-[#090909]/70 ${BODY}`}>Install, one line of setup, then your first run. Each guide has code you can copy.</p>
        <div className="mt-10"><FrameworkSwitcher /></div>
        {more.length > 0 && (
          <div className="mt-12">
            <h3 className={`text-[#090909]/60 ${LABEL}`}>More guides</h3>
            <ul className="mt-4 flex flex-wrap gap-2">
              {more.map((o) => (
                <li key={o.slug}>
                  <Link href={`/integrations/${o.slug}`} className="inline-flex min-h-11 items-center border-2 border-[#090909] px-4 font-mono text-[11px] uppercase tracking-[0.12em] transition-colors hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">{o.name}</Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

/** What do I actually write? Three steps and the four ways in, side by side. */
export function CodeSection() {
  return (
    <section className={`bg-[#090909] text-[#eceae3] ${PAD}`} aria-labelledby="code">
      <div className={`${WRAP} grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-16`}>
        <div>
          <Eyebrow>Three steps</Eyebrow>
          <h2 id="code" className={`mt-6 ${H2}`}>No proprietary agent.</h2>
          <ol className="mt-10 space-y-6">
            {steps.map(([title, body], i) => (
              <li key={title} className="grid grid-cols-[3rem_1fr] gap-4">
                <span className="font-pixel text-4xl leading-none text-[#f4d44d]">0{i + 1}</span>
                <div>
                  <h3 className="font-pixel text-2xl leading-none tracking-[-0.05em]">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-[#eceae3]/70">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <div className="min-w-0"><CodeTabs on="ink" /></div>
      </div>
    </section>
  );
}

export function IntegrationQuestions() {
  return <AskTheRobot items={integrationFaqs.map(({ q, a }) => [q, a] as const)} heading="Ask before you wire it up." />;
}
