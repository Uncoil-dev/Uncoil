// Content for the best tools guide. Kept apart from `@/lib/seo-pages` so the page's moving parts
// can import it without pulling server-only modules into the browser bundle.

/** The five questions that decide a tool. `icon` names the pixel icon drawn beside each one. */
export const chooseCriteria = [
  { id: "in", title: "How traces get in", short: "Getting traces in", body: "Look for OpenTelemetry support so your instrumentation is not locked to one vendor." },
  { id: "runs", title: "Whole runs, not single calls", short: "Whole runs", body: "An agent makes many model and tool calls per task. You want them in one trace, in order." },
  { id: "cost", title: "Cost you can act on", short: "Cost per run", body: "Cost per run and per task matters more than the monthly total." },
  { id: "eval", title: "Evaluation and alerts", short: "Evaluation and alerts", body: "Tracing tells you what happened. Evaluation and alerts tell you what to fix first." },
  { id: "where", title: "Where data lives", short: "Where data lives", body: "Check hosting options, such as an EU region or self-hosting, before you commit." },
] as const;

export type CriterionId = (typeof chooseCriteria)[number]["id"];

/** Steps for trying two tools side by side; they follow the advice on the switch page. */
export const trialSteps = [
  ["Send to both", "Point your OpenTelemetry exporter at each tool, or run both SDKs, for about a week."],
  ["Open the same run", "Take one real failed run and find it in each tool. Note how many clicks it takes."],
  ["Check the bill", "Run your real traffic through each price, not the example on the page."],
  ["Switch the old one off", "Keep it read-only if you want the history. Some tools' history can be imported into the new one; check first."],
] as const;
