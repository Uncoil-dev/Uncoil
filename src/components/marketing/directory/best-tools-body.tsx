import Link from "next/link";
import type { ReactNode } from "react";
import { comparisons } from "@/lib/seo-pages";

/** The five questions that decide a tool, each with the small picture of what to look for. */
export const chooseCriteria = [
  { id: "in", title: "How traces get in", body: "Look for OpenTelemetry support so your instrumentation is not locked to one vendor.", look: "otlp" },
  { id: "runs", title: "Whole runs, not single calls", body: "An agent makes many model and tool calls per task. You want them in one trace, in order.", look: "run" },
  { id: "cost", title: "Cost you can act on", body: "Cost per run and per task matters more than the monthly total.", look: "cost" },
  { id: "eval", title: "Evaluation and alerts", body: "Tracing tells you what happened. Evaluation and alerts tell you what to fix first.", look: "alert" },
  { id: "where", title: "Where data lives", body: "Check hosting options, such as an EU region or self-hosting, before you commit.", look: "where" },
] as const;

/** Steps for trying two tools side by side; they follow the advice on the switch page. */
export const trialSteps = [
  ["Send to both", "Point your OpenTelemetry exporter at each tool, or run both SDKs, for about a week."],
  ["Open the same run", "Take one real failed run and find it in each tool. Note how many clicks it takes."],
  ["Check the bill", "Run your real traffic through each price, not the example on the page."],
  ["Switch the old one off", "Keep it read-only if you want the history. Traces do not move over."],
] as const;

const BOX = "border-2 border-[#090909] bg-[#eceae3] shadow-[6px_6px_0_0_#090909] transition-colors duration-200 hover:bg-[#090909] hover:text-[#eceae3]";
const MONO = "font-mono text-[10px] uppercase tracking-[0.16em]";

function Look({ kind }: { kind: (typeof chooseCriteria)[number]["look"] }) {
  const mono = "font-mono text-[11px] leading-5";
  if (kind === "otlp") return <p className={`${mono} break-all`}>OTEL_EXPORTER_OTLP_ENDPOINT<br />=https://&lt;backend&gt;</p>;
  if (kind === "run")
    return (
      <div className="grid gap-1" aria-label="One run: a model call, two tool calls and a second model call, nested in order">
        {[["agent run", "0", "100"], ["model call", "0", "30"], ["tool: search", "30", "35"], ["tool: write", "65", "10"], ["model call", "75", "25"]].map(([n, l, w], i) => (
          <div key={i} className="flex items-center gap-2">
            <span className={`${MONO} w-24 shrink-0 text-[9px] opacity-70`}>{n}</span>
            <span className="relative h-2.5 flex-1 bg-current/10"><span className={`absolute inset-y-0 ${i === 3 ? "bg-[#f4d44d]" : "bg-current"}`} style={{ left: `${l}%`, width: `${w}%` }} /></span>
          </div>
        ))}
      </div>
    );
  if (kind === "cost")
    return (
      <p className={mono}>
        run 4821 &nbsp;<span className="font-bold">$0.043</span><br />
        run 4822 &nbsp;<span className="font-bold">$0.051</span><br />
        total &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;$412 <span className="opacity-60">(no run to blame)</span>
      </p>
    );
  if (kind === "alert") return <p className={mono}>failed 3 runs in a row<br />&rarr; alert &rarr; add to eval set</p>;
  return <p className={mono}>[ EU region ] &nbsp;[ self-hosted ]<br />[ US cloud ]</p>;
}

function Choose() {
  return (
    <section className="border-t-2 border-black bg-[#eceae3] px-5 py-16 text-[#090909] md:px-10 md:py-24" aria-labelledby="bt-choose">
      <div className="mx-auto max-w-[1280px]">
        <p className={`${MONO} opacity-60`}>How to choose</p>
        <h2 id="bt-choose" className="mt-4 max-w-3xl font-pixel text-[clamp(2.4rem,5.2vw,5rem)] leading-[0.9] tracking-[-0.07em] text-balance">Five questions that decide it.</h2>
        <ol className="mt-12 grid gap-8 md:grid-cols-2 lg:grid-cols-6">
          {chooseCriteria.map((c, i) => (
            <li key={c.id} className={`${i < 3 ? "lg:col-span-2" : "lg:col-span-3"} ${BOX} p-6 ${c.id === "runs" ? "!bg-[#f4d44d] hover:!bg-[#090909]" : ""}`}>
              <p className={`${MONO} opacity-60`}>0{i + 1}</p>
              <h3 className="mt-3 font-pixel text-3xl leading-[0.95] tracking-[-0.05em]">{c.title}</h3>
              <p className="mt-3 text-[15px] leading-6 opacity-80">{c.body}</p>
              <div className="mt-5 border-t-2 border-current/30 pt-4"><Look kind={c.look} /></div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Card({ children, to, us = false }: { children: ReactNode; to: string; us?: boolean }) {
  const base = "flex h-full flex-col border-2 p-6 transition-colors duration-200";
  const tone = us
    ? "border-[#eceae3] bg-[#f4d44d] text-[#090909] shadow-[6px_6px_0_0_#eceae3]"
    : "border-[#eceae3] bg-[#090909] text-[#eceae3] shadow-[6px_6px_0_0_#eceae3] hover:bg-[#eceae3] hover:text-[#090909]";
  return <Link href={to} className={`${base} ${tone} focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d]`}>{children}</Link>;
}

function Options() {
  return (
    <section className="bg-[#090909] px-5 py-16 text-[#eceae3] md:px-10 md:py-24" aria-labelledby="bt-options">
      <div className="mx-auto max-w-[1280px]">
        <p className={`${MONO} opacity-60`}>The options</p>
        <h2 id="bt-options" className="mt-4 max-w-3xl font-pixel text-[clamp(2.4rem,5.2vw,5rem)] leading-[0.9] tracking-[-0.07em] text-balance">Who each one fits.</h2>
        <p className="mt-6 max-w-2xl text-sm leading-6 opacity-70">We make Uncoil, so read this with that in mind. Descriptions of other tools are short summaries; check their sites for current features and pricing.</p>
        <ul className="mt-12 grid gap-8 md:grid-cols-2 lg:grid-cols-3">
          <li className="md:col-span-2 lg:col-span-3">
            <Card to="/product/trace-viewer" us>
              <p className={`${MONO} opacity-70`}>Uncoil</p>
              <p className="mt-3 max-w-3xl font-pixel text-3xl leading-[0.95] tracking-[-0.05em] md:text-4xl">Best when you run agents and want managed tracing, cost, alerts and evaluation, with an EU region.</p>
              <span className={`${MONO} mt-5`}>See the trace viewer &rarr;</span>
            </Card>
          </li>
          {comparisons.map((c) => (
            <li key={c.slug}>
              <Card to={`/compare/${c.slug}`}>
                <h3 className="font-pixel text-3xl leading-none tracking-[-0.05em]">{c.name}</h3>
                <p className={`${MONO} mt-5 opacity-60`}>Pick them when</p>
                <ul className="mt-2 grid gap-2 text-[15px] leading-6">
                  {c.pickThem.slice(0, 2).map((p) => <li key={p}>{p}</li>)}
                </ul>
                <span className={`${MONO} mt-auto pt-6`}>Uncoil vs {c.name} &rarr;</span>
              </Card>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Trial() {
  return (
    <section className="bg-[#eceae3] px-5 py-16 text-[#090909] md:px-10 md:py-24" aria-labelledby="bt-trial">
      <div className="mx-auto max-w-[1280px]">
        <p className={`${MONO} opacity-60`}>Before you commit</p>
        <h2 id="bt-trial" className="mt-4 max-w-3xl font-pixel text-[clamp(2.4rem,5.2vw,5rem)] leading-[0.9] tracking-[-0.07em] text-balance">Test two on your own traffic.</h2>
        <ol className="mt-12 grid gap-8 md:grid-cols-2 lg:grid-cols-4">
          {trialSteps.map(([t, b], i) => (
            <li key={t} className={`${BOX} p-6`}>
              <p className="font-pixel text-6xl leading-none tracking-[-0.06em]">{i + 1}</p>
              <h3 className="mt-4 font-mono text-xs font-medium uppercase tracking-[0.12em]">{t}</h3>
              <p className="mt-2 text-[15px] leading-6 opacity-80">{b}</p>
            </li>
          ))}
        </ol>
        <p className="mt-10 text-sm leading-6 opacity-70">
          <Link className="underline underline-offset-2" href="/tools/ai-observability-cost-calculator">Run your numbers through the bill calculator</Link> or read <Link className="underline underline-offset-2" href="/switch">how to switch</Link>.
        </p>
      </div>
    </section>
  );
}

export function BestToolsBody() {
  return (
    <>
      <Choose />
      <Options />
      <Trial />
    </>
  );
}
