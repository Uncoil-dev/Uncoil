import { uncoilRows } from "@/lib/seo-pages";

/** The five questions that decide which tool fits, each with what Uncoil offers for it. */
export const criteria = [
  { q: "How traces get in", look: "Look for OpenTelemetry support so your instrumentation is not locked to one vendor.", uncoil: "OpenTelemetry (OTLP) over HTTP, or the TypeScript and Python SDKs." },
  { q: "Whole runs, not single calls", look: "An agent makes many model and tool calls per task. You want them in one trace, in order.", uncoil: "One run, with its model and tool calls nested in order." },
  { q: "Cost you can act on", look: "Cost per run and per task matters more than the monthly total.", uncoil: uncoilRows.cost },
  { q: "Evaluation and alerts", look: "Tracing tells you what happened. Evaluation and alerts tell you what to fix first.", uncoil: uncoilRows.eval },
  { q: "Where data lives", look: "Check hosting options, such as an EU region or self-hosting, before you commit.", uncoil: uncoilRows.region },
] as const;

/** Running two tools side by side for a week, as the switching page describes it. */
export const trialSteps = [
  { n: "1", title: "Send to both", body: "Point your OpenTelemetry exporter at a second endpoint. The instrumentation stays the same." },
  { n: "2", title: "Check the runs", body: "Look at one real run in each tool. Are the model and tool calls there, in order?" },
  { n: "3", title: "Switch one off", body: "Keep the old tool read-only for as long as you want its history." },
] as const;
