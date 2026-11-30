import type { Answer } from "../types";

export const findAgentLoop: Answer = {
  slug: "find-ai-agent-loop",
  question: "How do I find out why my AI agent is stuck in a loop?",
  title: "Finding out why an agent is stuck in a loop",
  answer:
    "Open the run's trace and look for the same tool span repeating with an identical input. If the input never changes, the agent is not making progress and its stop condition is never met.",
  steps: [
    { heading: "Open the run", body: "Pick the long or unfinished run from the runs list and open its trace." },
    { heading: "Look for repeated tool spans", body: "Scan the tool spans in order. The same tool name with the same input several times in a row is the loop." },
    { heading: "Check the stop condition and step limit", body: "Read the output of the last repeated step. Find what your code expects to see before it stops, and whether a step limit exists at all." },
    { heading: "Add a max-steps guard", body: "Count steps in your agent loop and end the run with an error when the count passes a limit you choose. The failed run then shows up in the trace." },
    { heading: "Alert on run length", body: "Create an alert rule on slow runs (p95) so you hear about runs that take far longer than usual." },
  ],
  table: {
    caption: "Loop signals in a trace",
    columns: ["Signal", "What you see", "What it usually means"],
    rows: [
      ["Same tool, same input", "Repeated tool spans with identical input", "The tool result is not changing the agent's next move"],
      ["Same tool, changing input", "Repeated tool spans with slightly different input", "The agent is retrying a failing call with small edits"],
      ["Error then retry", "A failed span followed by the same call", "No retry limit, or the error is never handled"],
      ["Growing model calls", "Many model-call spans and rising cost in one run", "The agent keeps asking the model without finishing"],
      ["Run never ends", "A run with no final step and a long duration", "The stop condition cannot be reached"],
    ],
  },
  points: [
    { heading: "What needs to be recorded", body: "Loops only show up if tool calls are recorded as spans with their input, so instrument them first." },
    { heading: "Alerts report, they do not stop", body: "An alert rule tells you about a slow or costly run. It does not end the run, so keep the max-steps guard in your code." },
  ],
  link: { href: "/docs/tool-calls", label: "Instrument tool calls" },
  related: [
    { href: "/docs/alerts", label: "Set up alert rules" },
    { href: "/answers/debug-failing-ai-agent-run", label: "Debug a failing agent run" },
    { href: "/answers/alert-when-ai-agent-spends-too-much", label: "Get alerted on spend" },
  ],
};
