import { buildHealthReport, formatMs, formatUsd, HEALTH_REPORT_PRICE_USD, MAX_REPORT_SPANS, MIN_REPORT_SPANS, type HealthReport } from "@/lib/health-report";
import { sampleSpans } from "@/lib/health-report-sample";
import { FREE_DAILY_SPAN_LIMIT } from "@/lib/plan-limits";
import { planById } from "@/lib/pricing-plans";

/** The sample week, built once from the same code that builds a paid report. */
export const SAMPLE_REPORT: HealthReport = buildHealthReport(sampleSpans(), { now: new Date("2026-11-16T00:00:00Z") });

/** The four headline figures on the preview panel, taken from a report. */
export function headlineFigures(report: HealthReport) {
  return [
    ["Runs", report.totals.runs.toLocaleString("en-US")],
    ["Spend", formatUsd(report.totals.costUsd)],
    ["Runs that fail", `${(report.totals.failureRate * 100).toFixed(1)}%`],
    ["Slowest 5% of runs", formatMs(report.totals.p95RunMs)],
  ] as const;
}

/** The fixes shown on the preview: the first findings of a report, in the order the report ranks them. */
export function previewFindings(report: HealthReport, count = 3) {
  return report.findings.slice(0, count).map((f) => ({ title: f.title, fix: f.fix, monthlyUsd: f.monthlyUsd, severity: f.severity }));
}

/** Pay, upload, read: who acts at each stage and what happens there. */
export const STAGES = [
  { who: "you", name: "Pay once", tags: [`$${HEALTH_REPORT_PRICE_USD} on Stripe`, "no account", "no subscription"] },
  { who: "you", name: "Upload your runs", tags: ["JSON, JSON lines, CSV", "drop a file or paste", `${MIN_REPORT_SPANS} to ${MAX_REPORT_SPANS.toLocaleString("en-US")} steps`] },
  { who: "uncoil", name: "We add it up", tags: ["cost, errors, slow steps", "fixes in the order to do them", "a few seconds"] },
  { who: "you", name: "Read your report", tags: ["a private link", "share it", "save it as a PDF"] },
] as const;

/** Lines of the example upload that carry any of these fields, so the page can point at them. */
export function fieldLines(code: string, fields: readonly string[]) {
  return code.split("\n").flatMap((line, i) => (fields.some((f) => line.includes(`"${f}":`)) ? [i] : []));
}

/** Step fields the report reads, grouped by what they unlock. Names match the SDK export. */
export const FIELD_GROUPS = [
  { name: "Required", note: "Rows without these are skipped", fields: ["runId", "createdAt"] },
  { name: "Cost", note: "Spend by model and agent", fields: ["costUsd", "modelId", "inputTokens", "outputTokens"] },
  { name: "Speed", note: "Slow steps and slow runs", fields: ["latencyMs", "toolName", "spanType"] },
  { name: "Trouble", note: "Failures, retries, timeouts", fields: ["errorType", "errorMessage", "retryCount", "timedOut"] },
] as const;

export const LIMITS = `${MIN_REPORT_SPANS} to ${MAX_REPORT_SPANS.toLocaleString("en-US")} steps`;

export const KEPT = {
  read: ["Run ids and times", "Cost, tokens and model", "Tool names and latency", "Error types and messages"],
  kept: ["Totals per run, model, agent and day", "Step timings and the ranked fixes", "Short error messages, with emails, numbers and keys masked"],
  never: ["Prompt text", "Answer text"],
} as const;

export const FAQS = [
  { q: "How long until I have the report?", a: "A few seconds after you upload. You pay first, upload on the next page, and the report opens right away at a private link you can share or save as a PDF." },
  { q: "What if my data is the wrong shape?", a: "The page tells you what it could not read, and you can upload again with the same payment. If it still does not work, write to us and we will fix the report by hand." },
  { q: "Is this a subscription?", a: `No. You pay once. If you later want the same numbers live, send traces to Uncoil. Free covers ${planById("free").spanLimit.toLocaleString("en-US")} steps a month, up to ${FREE_DAILY_SPAN_LIMIT.toLocaleString("en-US")} a day.` },
] as const;
