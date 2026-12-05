import Link from "next/link";
import { CodePanel } from "@/components/marketing/company/code-panel";
import { FaqList } from "@/components/marketing/company/faq-list";
import { BuyButton } from "@/components/health-report/buy-button";
import { BODY, H2, H3, LABEL } from "@/components/marketing/home/ui";
import { EXAMPLE_SPANS_JSON, formatUsd, HEALTH_REPORT_PRICE_USD } from "@/lib/health-report";
import { FAQS, FIELD_GROUPS, headlineFigures, KEPT, LIMITS, previewFindings, SAMPLE_REPORT, STEPS } from "./data";

const WRAP = "mx-auto w-full max-w-[1280px]";
const SEC = "px-5 py-16 md:px-10 md:py-24";
const BOX_DARK = "border-2 border-[#eceae3] shadow-[6px_6px_0_0_#f4d44d]";
const BOX_CREAM = "border-2 border-[#090909] shadow-[6px_6px_0_0_#090909]";

function Eyebrow({ children, dark = true }: { children: string; dark?: boolean }) {
  return (
    <p className={`flex items-center gap-3 ${LABEL}`}>
      <span className={`size-2 ${dark ? "bg-[#f4d44d]" : "bg-[#090909]"}`} aria-hidden="true" />
      {children}
    </p>
  );
}

/** What do I get? A report built from the sample week, with the figures the report code produced. */
export function ReportPreview() {
  const figures = headlineFigures(SAMPLE_REPORT);
  const findings = previewFindings(SAMPLE_REPORT);
  const topCost = SAMPLE_REPORT.costByModel.slice(0, 3);
  return (
    <section className={`bg-[#090909] text-[#eceae3] ${SEC}`} aria-labelledby="hr-get">
      <div className={WRAP}>
        <Eyebrow>What you get</Eyebrow>
        <h2 id="hr-get" className={`mt-6 max-w-4xl ${H2}`}>One page that says what to fix first.</h2>
        <p className={`mt-6 max-w-xl opacity-75 ${BODY}`}>This is the sample report, a made-up support agent over one week. Yours has the same parts, filled from your runs.</p>
        <div className="mt-12 grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div className={`${BOX_DARK} p-6 md:p-8`}>
            <p className={`${LABEL} opacity-60`}>Sample · {SAMPLE_REPORT.period.days} days · {SAMPLE_REPORT.totals.spans.toLocaleString("en-US")} steps</p>
            <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-6">
              {figures.map(([label, value]) => (
                <div key={label}>
                  <dt className={`${LABEL} opacity-60`}>{label}</dt>
                  <dd className="mt-2 font-pixel text-4xl tracking-[-0.06em] md:text-5xl">{value}</dd>
                </div>
              ))}
            </dl>
            <p className={`mt-8 ${LABEL} opacity-60`}>Spend by model</p>
            <ul className="mt-3 space-y-3">
              {topCost.map((m) => (
                <li key={m.model} className="grid grid-cols-[7rem_1fr_3rem] items-center gap-3 font-mono text-[12px]">
                  <span className="truncate">{m.model}</span>
                  <span className="h-3 bg-[#eceae3]/15"><span className="block h-full bg-[#eceae3]" style={{ width: `${Math.max(4, m.share * 100)}%` }} /></span>
                  <span className="text-right">{Math.round(m.share * 100)}%</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className={`${LABEL} opacity-60`}>Fixes, ranked</p>
            <ol className="mt-4 space-y-5">
              {findings.map((f, i) => (
                <li key={f.title} className={`border-2 p-5 md:p-6 ${i === 0 ? "border-[#f4d44d] bg-[#f4d44d] text-[#090909]" : "border-[#eceae3]"}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-pixel text-2xl leading-none tracking-[-0.05em]">{f.title}</h3>
                    {f.monthlyUsd ? <span className={`${LABEL}`}>about {formatUsd(f.monthlyUsd)} a month</span> : null}
                  </div>
                  <p className={`mt-3 text-[15px] leading-6 ${i === 0 ? "opacity-85" : "opacity-75"}`}>{f.fix}</p>
                </li>
              ))}
            </ol>
            <Link href="/health-report/sample" className="mt-8 inline-flex min-h-12 items-center font-mono text-[11px] uppercase tracking-[0.14em] text-[#f4d44d] underline underline-offset-4 hover:text-[#eceae3]">Open the full sample report →</Link>
          </div>
        </div>
      </div>
    </section>
  );
}

function StepMock({ kind }: { kind: (typeof STEPS)[number]["mock"] }) {
  if (kind === "pay")
    return (
      <div className="flex items-center justify-between border-2 border-[#090909] px-4 py-3 font-mono text-[12px]">
        <span>Agent health report</span><span className="bg-[#090909] px-2 py-1 text-[#eceae3]">${HEALTH_REPORT_PRICE_USD}</span>
      </div>
    );
  if (kind === "file")
    return (
      <div className="border-2 border-dashed border-[#090909]/60 px-4 py-3 font-mono text-[12px]">
        steps.json <span className="opacity-60">· 4,812 steps</span>
      </div>
    );
  return (
    <div className="border-2 border-[#090909] px-4 py-3 font-mono text-[12px]">
      <span className="opacity-60">uncoil.dev/health-report/r/</span>7f3k…
    </div>
  );
}

/** How does it work? Three steps, each with the screen you will see. */
export function Steps() {
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SEC}`} aria-labelledby="hr-how">
      <div className={WRAP}>
        <Eyebrow dark={false}>How it works</Eyebrow>
        <h2 id="hr-how" className={`mt-6 max-w-3xl ${H2}`}>Pay, upload, read.</h2>
        <ol className="mt-12 grid gap-8 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className={`${BOX_CREAM} flex flex-col bg-[#eceae3] p-6 transition-colors hover:bg-[#090909] hover:text-[#eceae3]`}>
              <span className="font-pixel text-6xl leading-none tracking-[-0.06em]">{i + 1}</span>
              <h3 className={`mt-4 ${H3} !text-[2rem]`}>{s.title}</h3>
              <p className="mt-3 text-[15px] leading-6 opacity-80">{s.body}</p>
              <div className="mt-6 pt-2"><StepMock kind={s.mock} /></div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** What do I send? The file format, field by field. */
export function WhatToSend() {
  return (
    <section id="what-to-upload" className={`bg-[#090909] text-[#eceae3] ${SEC}`} aria-labelledby="hr-send">
      <div className={`${WRAP} grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-16`}>
        <div>
          <Eyebrow>What to send</Eyebrow>
          <h2 id="hr-send" className={`mt-6 ${H2}`}>The same steps the Uncoil SDK sends.</h2>
          <p className={`mt-6 max-w-md opacity-75 ${BODY}`}>One row per step, as JSON, JSON lines or CSV (use the names below as column headers). {LIMITS} per file. Leave out prompts and answers.</p>
          <dl className="mt-10 space-y-6">
            {FIELD_GROUPS.map((g) => (
              <div key={g.name} className="grid gap-2 sm:grid-cols-[7rem_1fr] sm:gap-6">
                <dt><span className={`${LABEL} ${g.name === "Required" ? "text-[#f4d44d]" : ""}`}>{g.name}</span><span className="mt-1 block text-[13px] opacity-60">{g.note}</span></dt>
                <dd className="font-mono text-[13px] leading-6">{g.fields.join(" · ")}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="min-w-0 self-start"><CodePanel code={EXAMPLE_SPANS_JSON} label="steps.json" className="!border-[#eceae3] shadow-[6px_6px_0_0_#f4d44d]" /></div>
      </div>
    </section>
  );
}

function Column({ title, items, strong = false }: { title: string; items: readonly string[]; strong?: boolean }) {
  return (
    <div className={`${strong ? "bg-[#090909] text-[#eceae3]" : ""} p-6 md:p-8`}>
      <p className={`${LABEL} ${strong ? "text-[#f4d44d]" : "opacity-60"}`}>{title}</p>
      <ul className="mt-5 space-y-3 text-[15px] leading-6">
        {items.map((i) => <li key={i} className="border-t border-current/20 pt-3">{i}</li>)}
      </ul>
    </div>
  );
}

/** Is my data safe? What is read, what is stored, what never is. */
export function WhatWeKeep() {
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SEC}`} aria-labelledby="hr-keep">
      <div className={WRAP}>
        <Eyebrow dark={false}>Your data</Eyebrow>
        <h2 id="hr-keep" className={`mt-6 max-w-4xl ${H2}`}>We keep the totals. Never the text.</h2>
        <div className={`${BOX_CREAM} mt-12 grid md:grid-cols-3 md:divide-x-2 md:divide-[#090909]`}>
          <Column title="We read, once" items={KEPT.read} />
          <Column title="We store, so the link keeps working" items={KEPT.kept} strong />
          <Column title="Never stored" items={KEPT.never} />
        </div>
      </div>
    </section>
  );
}

export function ReportQuestions() {
  return (
    <section className={`bg-[#090909] text-[#eceae3] ${SEC}`} aria-labelledby="hr-faq">
      <div className={WRAP}>
        <Eyebrow>Questions</Eyebrow>
        <h2 id="hr-faq" className={`mt-6 ${H2}`}>Before you buy.</h2>
        <div className="mt-10"><FaqList items={FAQS} dark /></div>
        <div className="mt-10"><BuyButton label={`Get my report · $${HEALTH_REPORT_PRICE_USD}`} /></div>
      </div>
    </section>
  );
}
