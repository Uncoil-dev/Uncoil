import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { comparisons, formatLastChecked, uncoilPlans, type Comparison, type Faq } from "@/lib/seo-pages";
import { GRID, GRID_RICH, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { BODY, H2, LABEL, WRAP, primary, secondary } from "@/components/marketing/home/ui";
import { QuestionPicker, Questions, TestTwo } from "./best-tools-motion";

export { chooseCriteria, trialSteps } from "./best-tools-data";

export const bestToolsFaq: readonly Faq[] = [
  { q: "What is LLM observability?", a: "LLM observability, also sold as LLM monitoring, is recording the model calls, tool calls, cost, latency and errors of an AI application so its behavior can be inspected and debugged in production." },
  { q: "What is the difference between LLM observability and AI agent observability?", a: "Agent observability follows whole multi-step runs, including tool calls, retries and handoffs, instead of single model requests." },
  { q: "Do I need a dedicated tool or can I use general APM?", a: "Some general monitoring tools, such as Datadog, now have an agent product that shows prompts, tool calls, cost and evaluations. If your company already uses one, try that first. A dedicated tool is smaller and built only around the agent run." },
  { q: "Can I switch tools later?", a: "It is easier if you send traces over OpenTelemetry, because the instrumentation stays the same when the backend changes." },
  { q: "What is the best free LLM observability tool?", a: "It depends on what you count. Logfire Personal has 10M records and 30 days of history for one admin. Uncoil Free has 50k spans and 30 days, Langfuse Hobby 50k units and 30 days, Datadog 40k model calls and 15 days, Opik Free 25k spans and 60 days, Arize AX Free 25k spans and 15 days. Helicone has a free plan but does not take new sign-ups now. If you would rather run it yourself, Langfuse, Helicone, Opik and Arize Phoenix can be self-hosted for free." },
  { q: "Which LLM observability tools can I self-host?", a: "Langfuse (MIT), Helicone (Apache 2.0), Opik (Apache 2.0), Uncoil (MIT), and Arize Phoenix and AgentOps (both Elastic License 2.0) can be run on your own servers. Logfire offers it on Enterprise. LangSmith offers self-hosting as an Enterprise add-on, Braintrust can run its data plane in your cloud on Enterprise, and W&B Weave has a self-managed option." },
  { q: "Is Uncoil the best choice?", a: "It depends on your needs. Uncoil fits teams that want managed tracing, cost, alerts and evaluation for agents, with an EU region. Other tools fit other needs, and each comparison page says when." },
];

const INK = { backgroundColor: "#090909" };

/** The light top: pixel title with the shadowed period, one line, two actions, then the five questions as a picker. */
export function BestToolsTop() {
  return (
    <PaperGround marks="pick" rich>
      <section aria-labelledby="bt-title" className="px-5 pb-14 pt-14 md:px-10 md:pb-20 md:pt-20">
        <div className={WRAP}>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end lg:gap-14">
            <h1 id="bt-title" className="font-pixel text-[clamp(3rem,7vw,6.5rem)] normal-case leading-[0.88] tracking-[-0.07em] text-balance">
              Best LLM observability tools<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
            </h1>
            <div>
              <p className={`max-w-[36rem] text-[#090909]/75 ${BODY}`}>
                The best tool is the one that matches how you collect traces, what you need to see and where your data has to live. Here is how to choose, and who each option fits.
              </p>
              <div className="mt-7 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center">
                <Link href="/compare" className={primary("cream")}>Compare Uncoil</Link>
                <a href={appHref("/sign-up")} className={secondary("cream")}>Start free</a>
              </div>
            </div>
          </div>
          <div className="mt-12 md:mt-16">
            <QuestionPicker />
          </div>
        </div>
      </section>
    </PaperGround>
  );
}

/** Who each option fits: one ruled sheet, Uncoil on the first line, then each tool with when to pick it. */
function Fits() {
  const cell = "block md:table-cell md:px-5 md:py-3 md:align-middle";
  return (
    <section aria-labelledby="bt-options" className="px-5 py-14 md:px-10 md:py-20">
      <div className={WRAP}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end lg:gap-14">
          <h2 id="bt-options" className={H2}>Who each one fits.</h2>
          <p className={`max-w-[42ch] text-[#090909]/70 ${BODY}`}>We make Uncoil, so read this with that in mind. Other tools are short summaries; check their sites for current features and pricing.</p>
        </div>
        <table className="mt-10 block w-full border-2 border-[#090909] bg-[#eceae3] text-left shadow-[6px_6px_0_0_#090909] md:mt-12 md:table">
          <caption className="sr-only">LLM observability tools and when to pick each one</caption>
          <thead className="hidden md:table-header-group">
            <tr className="border-b-2 border-[#090909]">
              <th scope="col" className={`w-[15rem] px-5 py-3 ${LABEL}`}>Tool</th>
              <th scope="col" className={`px-5 py-3 ${LABEL}`}>Pick it when</th>
              <th scope="col" className={`w-[9rem] px-5 py-3 ${LABEL}`}>Facts checked</th>
              <th scope="col" className="w-[15rem] px-5 py-3"><span className="sr-only">Comparison</span></th>
            </tr>
          </thead>
          <tbody className="block md:table-row-group">
            <tr className="block bg-[#f4d44d] p-5 md:table-row md:p-0">
              <th scope="row" className={`${cell} font-pixel text-[1.45rem] font-normal leading-none tracking-[-0.05em]`}>Uncoil</th>
              <td className={`${cell} pt-2 text-[15px] leading-6`}>You run agents and want managed tracing, cost, alerts and evaluation, with an EU region.</td>
              <td className={`${cell} hidden md:table-cell`} />
              <td className={`${cell} pt-3`}>
                <Link href="/product/trace-viewer" className={`inline-flex min-h-10 items-center gap-2 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>
                  Trace viewer <ArrowRight aria-hidden="true" className="size-3.5" />
                </Link>
              </td>
            </tr>
            {comparisons.map((c) => (
              <tr key={c.slug} className="block border-t-2 border-[#090909]/15 p-5 transition-colors duration-200 hover:bg-[#090909]/[0.04] md:table-row md:p-0">
                <th scope="row" className={`${cell} font-pixel text-[1.45rem] font-normal leading-none tracking-[-0.05em]`}>{c.name}</th>
                <td className={`${cell} pt-2 text-[15px] leading-6 text-[#090909]/80`}>
                  {c.pickThem[0]}
                </td>
                <td className={`${cell} pt-2 font-mono text-[12px] text-[#090909]/55`}>
                  <span className="md:hidden">Checked </span>
                  <time dateTime={c.lastChecked}>{formatLastChecked(c.lastChecked)}</time>
                </td>
                <td className={`${cell} pt-2`}>
                  <Link href={`/compare/${c.slug}`} className={`inline-flex min-h-10 items-center gap-2 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>
                    Uncoil vs {c.name} <ArrowRight aria-hidden="true" className="size-3.5" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** From a vendor's plan list: its free plan, if any, and the first plan you pay for. */
export function entryPlans(c: Pick<Comparison, "plans">) {
  const isFree = (price: string) => /^(\$0\b|free\b)/i.test(price);
  const plans = c.plans ?? [];
  // A hosted free plan is the fair comparison; a free self-hosted edition is shown only when there is no hosted one.
  const free = plans.find((p) => isFree(p.price) && !/host/i.test(p.price)) ?? plans.find((p) => isFree(p.price));
  return { free, paid: plans.find((p) => !isFree(p.price)) };
}

/** Where each product can run, as its own comparison page states it. */
export function hostingLine(c: Pick<Comparison, "rows">) {
  const hosting = c.rows.find(([area]) => area === "Hosting")?.[1];
  if (hosting) return hosting;
  const open = c.rows.find(([area]) => area === "Open source")?.[1];
  return open && `Open source: ${open}`;
}

/** Free plans and entry prices for every tool, read from the same checked facts as each comparison page. */
function Prices() {
  const cell = "block md:table-cell md:px-5 md:py-4 md:align-top";
  const plan = (p?: { name: string; price: string; includes: string }) =>
    p ? (
      <>
        <span className="font-mono text-[13px] font-semibold">{p.name} · {p.price}</span>
        <span className="mt-1 block text-[14px] leading-6 text-[#090909]/75">{p.includes}</span>
      </>
    ) : (
      <span className="text-[14px] text-[#090909]/55">Not listed; check their site</span>
    );
  const [free, pro] = uncoilPlans;
  return (
    <section aria-labelledby="bt-prices" className="px-5 py-14 md:px-10 md:py-20">
      <div className={WRAP}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end lg:gap-14">
          <h2 id="bt-prices" className={H2}>Free plans and first prices.</h2>
          <p className={`max-w-[42ch] text-[#090909]/70 ${BODY}`}>Read from each vendor&apos;s own pricing page on the date shown. We used Langfuse and LangSmith on their free plans and ran Phoenix ourselves. Units differ: spans, traces, requests or gigabytes, so price your own traffic.</p>
        </div>
        <table className="mt-10 block w-full border-2 border-[#090909] bg-[#eceae3] text-left shadow-[6px_6px_0_0_#090909] md:mt-12 md:table">
          <caption className="sr-only">Free plan, first paid plan and hosting for each LLM observability tool</caption>
          <thead className="hidden md:table-header-group">
            <tr className="border-b-2 border-[#090909]">
              <th scope="col" className={`w-[13rem] px-5 py-3 ${LABEL}`}>Tool</th>
              <th scope="col" className={`px-5 py-3 ${LABEL}`}>Free plan</th>
              <th scope="col" className={`px-5 py-3 ${LABEL}`}>First paid plan</th>
              <th scope="col" className={`w-[15rem] px-5 py-3 ${LABEL}`}>Where it runs</th>
            </tr>
          </thead>
          <tbody className="block md:table-row-group">
            <tr className="block bg-[#f4d44d] p-5 md:table-row md:p-0">
              <th scope="row" className={`${cell} font-pixel text-[1.45rem] font-normal leading-none tracking-[-0.05em]`}>Uncoil</th>
              <td className={`${cell} pt-3`}>{plan(free)}</td>
              <td className={`${cell} pt-3`}>{plan(pro)}</td>
              <td className={`${cell} pt-3 text-[14px] leading-6`}>Managed cloud, EU region</td>
            </tr>
            {comparisons.map((c) => {
              const { free: f, paid } = entryPlans(c);
              return (
                <tr key={c.slug} className="block border-t-2 border-[#090909]/15 p-5 md:table-row md:p-0">
                  <th scope="row" className={`${cell} font-normal`}>
                    <Link href={`/compare/${c.slug}`} className="font-pixel text-[1.45rem] leading-none tracking-[-0.05em] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">{c.name}</Link>
                    <span className="mt-2 block font-mono text-[12px] text-[#090909]/55">Checked <time dateTime={c.lastChecked}>{formatLastChecked(c.lastChecked)}</time></span>
                  </th>
                  <td className={`${cell} pt-3`}>{plan(f)}</td>
                  <td className={`${cell} pt-3`}>{plan(paid)}</td>
                  <td className={`${cell} pt-3 text-[14px] leading-6 text-[#090909]/75`}>{hostingLine(c) ?? "See their site"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Late questions: the heading and next reads on the left, answers that slide open on the right. */
function Answers() {
  return (
    <section aria-labelledby="bt-faq" className="px-5 py-14 md:px-10 md:py-20">
      <div className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-14`}>
        <div>
          <h2 id="bt-faq" className={H2}>Quick answers.</h2>
          <p className={`${LABEL} mt-8 text-[#090909]/60`}>Read next</p>
          <ul className="mt-3 grid gap-1 text-[15px]">
            {[
              ["The AI agent observability guide", "/blog/ai-agent-observability-complete-guide"],
              ["Send OpenTelemetry traces", "/docs/integrations"],
              ["Pricing", "/pricing"],
            ].map(([t, href]) => (
              <li key={href}>
                <Link href={href} className="inline-flex min-h-10 items-center gap-2 underline underline-offset-4 hover:text-[#090909]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">
                  {t} <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="border-t-2 border-[#090909]">
          {bestToolsFaq.map(({ q, a }) => (
            <details
              key={q}
              className="group border-b border-[#090909]/25 [interpolate-size:allow-keywords] [&::details-content]:h-0 [&::details-content]:overflow-hidden [&::details-content]:transition-[height,content-visibility] [&::details-content]:duration-300 [&::details-content]:ease-out [&::details-content]:[transition-behavior:allow-discrete] motion-reduce:[&::details-content]:transition-none open:[&::details-content]:h-auto"
            >
              <summary className="flex min-h-14 cursor-pointer list-none items-center gap-4 py-4 marker:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] [&::-webkit-details-marker]:hidden">
                <span className="flex-1 font-pixel text-[clamp(1.2rem,1.7vw,1.5rem)] leading-[1.1] tracking-[-0.04em]">{q}</span>
                <svg viewBox="0 0 7 7" aria-hidden="true" className="size-3.5 shrink-0" shapeRendering="crispEdges">
                  <rect y="3" width="7" height="1" fill="currentColor" />
                  <rect x="3" width="1" height="7" fill="currentColor" className="origin-center transition-transform duration-300 ease-out [transform-box:fill-box] group-open:scale-y-0 motion-reduce:transition-none" />
                </svg>
              </summary>
              <p className="max-w-[60ch] translate-y-1 pb-5 text-[16px] leading-7 text-[#090909]/75 opacity-0 transition-[opacity,translate] duration-300 ease-out group-open:translate-y-0 group-open:opacity-100 motion-reduce:transition-none">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Everything under the top, in order, each join drawn in the textures of the two parts it joins. */
export function BestToolsBody() {
  return (
    <>
      <SeamBand from={GRID_RICH} to={INK} kind="dissolve" seed={2} />
      <Questions />
      <SeamBand from={INK} to={GRID} kind="stairs" seed={3} />
      <PaperGround marks="shelf">
        <Fits />
        <Prices />
      </PaperGround>
      <SeamBand from={GRID} to={INK} kind="scan" seed={4} />
      <TestTwo />
      <SeamBand from={INK} to={GRID} kind="melt" seed={6} />
      <PaperGround marks="asked">
        <Answers />
      </PaperGround>
      <SeamBand from={GRID} to={INK_GRID} kind="dissolve" seed={5} />
    </>
  );
}

