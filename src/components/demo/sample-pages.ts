import { demoSummary } from "@/lib/demo/demo-queries";

/** Sample content for the demo pages that have no generated records of their own. */
export type SampleTable = { title: string; head: string[]; rows: string[][]; right?: number[] };
export type SamplePage = { title: string; intro: string; tables: SampleTable[]; cta: string };

const CTA = "Create a free project to build your own.";

const SAMPLE_PAGES: Record<string, SamplePage> = {
  explore: {
    title: "Explore", intro: "Slice every step by any field and save the question as a view.", cta: CTA,
    tables: [{ title: "Saved questions", head: ["Question", "Group by", "Measure"], rows: [
      ["Which tools fail most?", "Tool", "Error rate"], ["What does each customer plan cost us?", "Plan", "Cost per run"], ["Where is time spent?", "Step type", "p95 latency"], ["Which release is slowest?", "Release", "p95 latency"]] }],
  },
  prompts: {
    title: "Prompts", intro: "Version, compare and roll back the prompts your agents run.", cta: CTA,
    tables: [{ title: "Prompts", head: ["Prompt", "Live version", "Versions", "Runs (7 days)", "Last change"], right: [3], rows: [] }],
  },
  scores: {
    title: "Scores", intro: "Quality scores attached to runs, from people, rules and model judges.", cta: CTA,
    tables: [{ title: "Score definitions", head: ["Score", "Type", "Scored runs (30 days)", "Average"], right: [2, 3], rows: [
      ["Answer is correct", "Model judge", "", "0.91"], ["Polite tone", "Model judge", "", "0.97"], ["Resolved without a human", "Rule", "", "0.84"], ["Customer thumbs up", "User feedback", "", "0.88"]] }],
  },
  evaluators: {
    title: "Evaluators", intro: "Automatic checks that score new runs as they arrive.", cta: CTA,
    tables: [{ title: "Evaluators", head: ["Name", "Checks", "Runs on", "Status"], rows: [
      ["Correct answer", "Answer matches the tool results", "10% of production", "Running"], ["Tone", "Polite and clear", "10% of production", "Running"], ["Refund policy", "Refund follows policy", "All refund-agent runs", "Running"], ["Hallucinated order id", "Order ids exist in tool output", "All runs", "Paused"]] }],
  },
  "human-annotation": {
    title: "Human annotation", intro: "Queues where teammates review runs and leave a label.", cta: CTA,
    tables: [{ title: "Queues", head: ["Queue", "Waiting", "Reviewed this week", "Reviewers"], right: [1, 2], rows: [
      ["Failed refunds", "12", "41", "Maya, Jonas"], ["Low-scoring answers", "27", "63", "Priya"], ["New release spot check", "8", "20", "Maya"]] }],
  },
  datasets: {
    title: "Datasets", intro: "Sets of real inputs with expected answers, built from production runs.", cta: CTA,
    tables: [{ title: "Datasets", head: ["Name", "Items", "Created from", "Last used"], right: [1], rows: [
      ["Refund edge cases", "86", "Failed refund runs", "2 days ago"], ["Billing questions", "140", "Production, support-agent", "5 days ago"], ["Order lookups", "64", "Production, order-status", "last week"]] }],
  },
  experiments: {
    title: "Experiments", intro: "Run a dataset through two versions and compare quality, cost and speed.", cta: CTA,
    tables: [{ title: "Recent experiments", head: ["Experiment", "Compared", "Quality", "Cost", "p95"], rows: [
      ["Refund prompt v19", "v18 → v19", "+4 points", "−9%", "−0.6 s"], ["Cheaper answer model", "claude-opus-5-6 → claude-sonnet-5-6", "−2 points", "−50%", "−1.9 s"], ["Shorter system prompt", "v17 → v18", "+1 point", "−12%", "−0.3 s"]] }],
  },
  settings: {
    title: "Settings", intro: "Project details, members and retention.", cta: "Create a free project to manage your own.",
    tables: [
      { title: "Project", head: ["Setting", "Value"], rows: [["Name", "support-agent"], ["Region", "EU"], ["Data kept for", "90 days"], ["Environments", "production, staging"]] },
      { title: "Members", head: ["Name", "Role", "Last active"], rows: [["Maya", "Owner", "today"], ["Jonas", "Admin", "yesterday"], ["Priya", "Member", "3 days ago"]] },
    ],
  },
};

const PROMPTS = ["support-agent", "order-status", "onboarding-helper", "refund-agent"];
const count = (value: number) => Math.round(value).toLocaleString("en-US");

/** A sample page, with its run counts and prompt versions taken from the generated runs so they match the other pages. */
export function samplePage(view: string, nowMs = Date.now()): SamplePage | undefined {
  const page = Object.hasOwn(SAMPLE_PAGES, view) ? SAMPLE_PAGES[view]! : undefined;
  if (!page || (view !== "prompts" && view !== "scores")) return page;
  const summary = demoSummary(view === "prompts" ? 7 : 30, nowMs);
  const [table] = page.tables as [SampleTable];
  if (view === "prompts") {
    // Every demo agent moved to v19 at the start of the day (see `promptVersion` in demo-project.ts).
    const rows = PROMPTS.map((name) => [name, "v19", "19", count(summary.traceNames.find((row) => row.name === name)?.traces ?? 0), "today"]);
    return { ...page, tables: [{ ...table, rows }] };
  }
  // The model judges score 10% of production, as the Evaluators page says; the rule scores every run.
  const judged = count(summary.releases.reduce((sum, row) => sum + row.traces, 0) / 10);
  const scored = [judged, judged, count(summary.stats.traces), count(summary.stats.traces * 0.06)];
  return { ...page, tables: [{ ...table, rows: table.rows.map((row, i) => row.map((cell, j) => (j === 2 ? scored[i]! : cell))) }] };
}
