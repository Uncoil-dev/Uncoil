import type { Answer } from "../types";

export const findSlowestStep: Answer = {
  slug: "find-the-slowest-step-in-an-ai-agent-run",
  question: "How do I find the slowest step in an AI agent run?",
  title: "Finding the slowest step in an agent run",
  answer:
    "Open the run in the trace viewer, read the waterfall to see which step is longest, then check the critical path. The critical path lists the steps that set the run's duration, so a long step that ran in parallel does not mislead you.",
  steps: [
    { heading: "Open the run", body: "Pick a slow run from the traces list. The trace panel shows the slowest step on the path that set the run's duration." },
    { heading: "Read the waterfall", body: "Each step is a bar on a shared time axis. Look for the longest bar and for gaps where no step is running." },
    { heading: "Check the critical path", body: "The critical path panel shows time spent inside steps, time spent waiting between steps, how much work overlapped, and the top bottlenecks ranked by duration." },
    { heading: "Compare P95 per step", body: "Open the steps view, group by step, and compare the p50 and p95 latency columns. A step with a high p95 but a normal p50 is slow only some of the time." },
  ],
  table: {
    caption: "Where time usually goes and what to check",
    columns: ["Where time goes", "What to check"],
    rows: [
      ["Model call", "Output length, the model used and how many times the loop called the model."],
      ["Tool call", "Slow external APIs, sequential calls that could run in parallel, and retries."],
      ["Retrieval", "Search or database latency and how much text is returned for each query."],
      ["Waiting", "Idle time between steps on the critical path, such as queueing or code that runs outside any step."],
    ],
  },
  points: [
    { heading: "Longest is not always slowest", body: "Work that overlaps in time can show a long bar that never held up the run. The critical path counts only the steps that set the run's duration." },
    { heading: "Use percentiles", body: "One slow run can be an outlier. Comparing p95 across many runs shows whether a step is slow often enough to be worth fixing." },
  ],
  link: { href: "/product/trace-viewer", label: "See the trace viewer" },
  related: [
    { href: "/glossary/p95-latency", label: "P95 latency" },
    { href: "/glossary/latency", label: "Latency" },
    { href: "/answers/debug-failing-ai-agent-run", label: "Debugging a failing agent run" },
  ],
};
