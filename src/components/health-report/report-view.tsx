import { appHref } from "@/lib/app-links";
import Link from "next/link";
import type { ReactNode } from "react";
import { formatMs, formatUsd, type Finding, type HealthReport } from "@/lib/health-report";
import { PrintButton } from "@/components/health-report/print-button";
import { FREE_DAILY_SPAN_LIMIT } from "@/lib/plan-limits";
import { planById } from "@/lib/pricing-plans";
import { DASHES, GRAIN, GRID_RICH, INK_GRID } from "@/components/marketing/home/paper";
import { LABEL, primary, secondary } from "@/components/marketing/home/ui";

const pct = (value: number, digits = 1) => `${(value * 100).toFixed(digits)}%`;
const dateText = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** One small square before the severity word: filled for high, yellow for medium, outlined for low. */
const severityMark: Record<Finding["severity"], string> = {
  high: "bg-current",
  medium: "bg-[#f4d44d] outline outline-1 outline-current",
  low: "outline outline-1 outline-current",
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-16 break-inside-avoid-page border-t-2 border-black pt-6 print:mt-8">
      <h2 className="font-pixel normal-case text-[clamp(1.9rem,3.4vw,3rem)] leading-[0.92] tracking-[-0.06em]">{title}</h2>
      <div className="mt-6">{children}</div>
    </section>
  );
}

function Bar({ value, max = 1 }: { value: number; max?: number }) {
  return (
    <div className="h-3 w-full border border-black/40 print:border-black" aria-hidden="true">
      <div className="h-full bg-black" style={{ width: `${Math.max(1, Math.min(100, (value / (max || 1)) * 100))}%` }} />
    </div>
  );
}

const th = "py-2 pr-4 text-left font-mono text-[10px] font-normal uppercase tracking-[0.14em] text-black/55";
const td = "py-3 pr-4 align-top text-sm";

/**
 * The finished report, on the site's drafting sheet. Used for paid reports and for the public
 * sample. The headline figures sit on one dark band, the first fix is the one dark card, and
 * printing drops the grounds and buttons so the PDF is plain black on white.
 */
export function ReportView({ report, sample = false }: { report: HealthReport; sample?: boolean }) {
  const t = report.totals;
  const maxDaily = Math.max(...report.daily.map((d) => d.costUsd), 0.0001);
  const stats: [string, string][] = [
    [String(t.runs.toLocaleString("en-US")), "Runs"],
    [pct(t.failureRate), "Runs that failed"],
    [formatUsd(t.costUsd), `Spend, ${report.period.days} days`],
    [formatUsd(t.avgCostPerRunUsd), "Average cost per run"],
    [formatMs(t.p95RunMs), "Slowest 5% of runs"],
  ];
  const savings = report.findings.reduce((sum, f) => sum + (f.monthlyUsd ?? 0), 0);

  return (
    <article className="relative isolate text-black print:!bg-white" style={GRID_RICH}>
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 print:hidden" style={GRAIN} />
      <header className="mx-auto max-w-[1100px] px-5 pb-10 pt-14 md:px-10 md:pb-14 md:pt-20">
        <p className={`text-black/60 ${LABEL}`}>{sample ? "Sample report · made-up data" : "Agent health report"}</p>
        <h1 className="mt-5 font-pixel normal-case text-[clamp(2.6rem,7vw,5.5rem)] leading-[0.88] tracking-[-0.08em]">
          Your agents, in numbers<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909] print:text-black print:[text-shadow:none]">.</span>
        </h1>
        <p className="mt-5 max-w-xl text-base leading-7 text-black/70">
          {t.spans.toLocaleString("en-US")} steps from {t.runs.toLocaleString("en-US")} runs, {dateText(report.period.from)} to {dateText(report.period.to)}. Built {dateText(report.generatedAt)}.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-4 print:hidden">
          <PrintButton />
          {sample ? <Link href="/health-report" className={secondary("cream")}>Get one for my agents</Link> : null}
        </div>
      </header>

      <div className="bg-[#090909] text-[#eceae3] print:border-y-2 print:border-black print:!bg-white print:text-black" style={DASHES}>
        <dl className="mx-auto grid max-w-[1100px] grid-cols-2 md:grid-cols-5 md:px-10">
          {stats.map(([value, label], i) => (
            <div key={label} className={`flex flex-col-reverse border-[#eceae3]/20 px-5 py-7 md:px-5 print:border-black/30 ${i ? "md:border-l" : ""} ${i % 2 ? "border-l md:border-l" : ""} ${i > 1 ? "border-t md:border-t-0" : ""}`}>
              <dt className={`mt-3 text-[#eceae3]/60 print:text-black/60 ${LABEL}`}>{label}</dt>
              <dd className="font-pixel text-[clamp(1.9rem,3.2vw,2.6rem)] leading-none tracking-[-0.06em]">{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="mx-auto max-w-[1100px] px-5 pb-20 pt-2 md:px-10">
        <Section title={report.findings.length ? "What to fix first" : "Nothing alarming"}>
          {report.findings.length === 0 ? <p className="max-w-xl text-base leading-7 text-black/70">No step stood out. Failures, retries and slow tails were all within normal range for this data. Run it again after your next release to see if that holds.</p> : (
            <>
              {savings > 0 ? (
                <p className="mb-8 max-w-xl text-base leading-7 text-black/70">
                  Fixing the items below could save about <strong className="font-pixel text-[1.6em] font-normal leading-none tracking-[-0.05em] text-black">{formatUsd(savings)} a month</strong> at this volume. These are estimates from your own numbers, not promises.
                </p>
              ) : null}
              <ol className="grid gap-6">
                {report.findings.map((finding, i) => {
                  const lead = i === 0;
                  return (
                    <li key={finding.title} className={`break-inside-avoid border-2 border-black p-5 md:p-6 print:!bg-white print:text-black print:shadow-none ${lead ? "bg-[#090909] text-[#eceae3] shadow-[8px_8px_0_0_#f4d44d]" : "bg-[#eceae3] shadow-[6px_6px_0_0_#090909]"}`}>
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                        <span className="font-pixel text-3xl leading-none">{i + 1}</span>
                        <span className={`inline-flex items-center gap-2 ${LABEL}`}><span aria-hidden="true" className={`size-2 ${severityMark[finding.severity]}`} />{finding.severity}</span>
                        {finding.monthlyUsd ? <span className={`${lead ? "text-[#eceae3]/65" : "text-black/60"} ${LABEL} print:text-black/60`}>≈ {formatUsd(finding.monthlyUsd)} a month</span> : null}
                      </div>
                      <h3 className="mt-4 text-xl font-semibold leading-snug">{finding.title}</h3>
                      <p className={`mt-2 max-w-3xl text-[15px] leading-6 ${lead ? "text-[#eceae3]/70" : "text-black/70"} print:text-black/70`}>{finding.detail}</p>
                      <p className={`mt-4 max-w-3xl border-l-4 pl-3 text-[15px] leading-6 ${lead ? "border-[#f4d44d]" : "border-black"} print:border-black`}><strong>Fix:</strong> {finding.fix}</p>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </Section>

        <Section title="Where the money goes">
          <div className="grid gap-10 md:grid-cols-2">
            <div>
              <h3 className={`text-black/55 ${LABEL}`}>By model</h3>
              <ul className="mt-4 grid gap-4">
                {report.costByModel.length === 0 ? <li className="text-sm text-black/60">No model names in this data.</li> : report.costByModel.map((m) => (
                  <li key={m.model}>
                    <div className="flex justify-between gap-3 text-sm"><span className="font-mono">{m.model}</span><span>{formatUsd(m.costUsd)} · {pct(m.share, 0)}</span></div>
                    <div className="mt-1"><Bar value={m.share} /></div>
                    <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.1em] text-black/50">{m.calls.toLocaleString("en-US")} calls · {formatUsd(m.avgCostPerCallUsd)} each</p>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className={`text-black/55 ${LABEL}`}>By agent</h3>
              <div className="mt-2 overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Agent</th><th className={th}>Runs</th><th className={th}>Spend</th><th className={th}>Failed</th></tr></thead>
                <tbody className="divide-y divide-black/15">{report.costByAgent.map((a) => (
                  <tr key={a.name}><td className={`${td} font-mono`}>{a.name}</td><td className={td}>{a.runs.toLocaleString("en-US")}</td><td className={td}>{formatUsd(a.costUsd)}</td><td className={td}>{pct(a.failureRate)}</td></tr>
                ))}</tbody></table></div>
            </div>
          </div>
          <h3 className={`mt-10 text-black/55 ${LABEL}`}>Five most expensive runs</h3>
          <div className="mt-2 overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Run</th><th className={th}>Agent</th><th className={th}>Steps</th><th className={th}>Cost</th><th className={th}>Result</th></tr></thead>
            <tbody className="divide-y divide-black/15">{report.costliestRuns.map((r) => (
              <tr key={r.runId}><td className={`${td} font-mono`}>{r.runId}</td><td className={td}>{r.name}</td><td className={td}>{r.spans}</td><td className={td}>{formatUsd(r.costUsd)}</td><td className={td}>{r.failed ? "Failed" : "Finished"}</td></tr>
            ))}</tbody></table></div>
        </Section>

        <Section title="What breaks, and where">
          {report.errors.length === 0 ? <p className="text-sm text-black/70">No errors in this data.</p> : (
            <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Error</th><th className={th}>Step</th><th className={th}>Times</th><th className={th}>Last seen</th></tr></thead>
              <tbody className="divide-y divide-black/15">{report.errors.map((e) => (
                <tr key={e.label}><td className={td}><span className="font-mono text-xs">{e.label}</span><br /><span className="text-black/55">e.g. {e.example}</span></td><td className={`${td} font-mono`}>{e.step}</td><td className={td}>{e.count}</td><td className={td}>{dateText(e.lastSeen)}</td></tr>
              ))}</tbody></table></div>
          )}
          <p className="mt-4 text-sm text-black/60">{t.failedRuns} runs ended on an error. {t.recoveredRuns} more hit an error but recovered by the end of the run.</p>
        </Section>

        <Section title="Slow steps">
          <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Step</th><th className={th}>Calls</th><th className={th}>Typical</th><th className={th}>Slowest 5%</th><th className={th}>Share of time</th></tr></thead>
            <tbody className="divide-y divide-black/15">{report.steps.map((s) => (
              <tr key={s.step}><td className={`${td} font-mono`}>{s.step}<br /><span className="font-sans text-[11px] uppercase tracking-[0.1em] text-black/45">{s.kind}{s.errors ? ` · ${s.errors} errors` : ""}</span></td><td className={td}>{s.calls.toLocaleString("en-US")}</td><td className={td}>{formatMs(s.p50Ms)}</td><td className={td}>{formatMs(s.p95Ms)}</td><td className={`${td} w-40`}>{pct(s.shareOfTime, 0)}<Bar value={s.shareOfTime} /></td></tr>
            ))}</tbody></table></div>
        </Section>

        <Section title="Day by day">
          <ul className="grid gap-2">
            {report.daily.map((d) => (
              <li key={d.day} className="grid grid-cols-[4rem_1fr] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[5.5rem_1fr_11rem]">
                <span className="font-mono text-xs">{d.day.slice(5)}</span>
                <Bar value={d.costUsd} max={maxDaily} />
                <span className="col-start-2 text-black/70 sm:col-start-auto sm:text-right">{formatUsd(d.costUsd)} · {d.runs} runs{d.failedRuns ? ` · ${d.failedRuns} failed` : ""}</span>
              </li>
            ))}
          </ul>
        </Section>

        <section className="relative isolate mt-20 border-2 border-black p-6 text-[#eceae3] shadow-[8px_8px_0_0_#090909] print:hidden md:p-10" style={INK_GRID}>
          <h2 className="max-w-2xl font-pixel normal-case text-[clamp(1.9rem,3.4vw,3rem)] leading-[0.92] tracking-[-0.06em]">Send traces to Uncoil and the report builds itself.</h2>
          <p className="mt-4 max-w-xl text-base leading-7 text-[#eceae3]/70">Same numbers, live, with cost and error alerts on paid plans. Free up to {planById("free").spanLimit.toLocaleString("en-US")} steps a month, {FREE_DAILY_SPAN_LIMIT.toLocaleString("en-US")} a day.</p>
          <Link href={appHref("/sign-up")} className={`mt-8 ${primary("ink")}`}>Start free</Link>
        </section>

        <p className="mt-12 max-w-2xl text-xs leading-5 text-black/55">
          How we built this: we read your steps once, added up cost, time and errors, and kept only what this page shows. Prompts and answers are never stored. Emails, phone and card numbers and API keys in error messages are masked. A run counts as failed when its last step errored. Savings are rough estimates based on this period only{report.skippedRows ? `. ${report.skippedRows} rows could not be read and were skipped` : ""}.
        </p>
      </div>
    </article>
  );
}
