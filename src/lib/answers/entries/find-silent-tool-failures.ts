import type { Answer } from "../types";

export const findSilentToolFailures: Answer = {
  slug: "find-silent-tool-failures",
  question: "How do I find tool calls that fail silently in an agent?",
  title: "Finding tool calls that fail silently",
  answer:
    "Record every tool call's input and output on its span, then look for successful spans whose output is empty or contains error text. Score those outputs with a simple check so you can track how often it happens.",
  steps: [
    { heading: "Record tool input and output", body: "Wrap each tool with observe so the arguments and the result are stored on the span. Without the output you cannot tell a good result from an empty one." },
    { heading: "Filter for empty outputs", body: "Search the tool spans for results that are empty, null, an empty list or an empty object. A search that returns nothing may be correct, so check the input before you decide." },
    { heading: "Look for error text in successful spans", body: "Some tools catch an exception and return a message such as \"error\", \"not found\" or \"timed out\" as normal output. Scan spans with a success status for that wording." },
    { heading: "Score the outputs", body: "Add a check to your code that flags empty or error-shaped results and record it as a score on the run, so the problem becomes a number you can filter by." },
    { heading: "Alert on the rate", body: "Watch how often the check trips. If your code fails the run when it does, a Failed runs alert rule can tell you when the count passes a limit." },
  ],
  table: {
    caption: "Common silent-failure patterns and what to look for in the trace",
    columns: ["Pattern", "What the span shows", "What to check"],
    rows: [
      ["Empty result", "Success status, output is empty or null", "Whether the input should have matched anything"],
      ["Error text as output", "Success status, output reads like an error message", "Whether the tool catches exceptions and returns them as text"],
      ["Partial result", "Fewer items than the input asked for", "Limits, pagination and timeouts in the tool"],
      ["Stale or default value", "Output is a placeholder or fallback value", "Whether a failed lookup falls back instead of raising"],
      ["Ignored result", "Tool output is fine but the next model call does not use it", "The prompt and how the result is passed back"],
    ],
  },
  points: [
    { heading: "Why the run looks fine", body: "A tool that returns without raising leaves no error on the span, so the run finishes with a success status while the final answer is wrong." },
    { heading: "Fix the cause in the tool", body: "Once you find a pattern, make the tool raise on failure so the span records an error type and message instead of passing the problem on." },
  ],
  link: { href: "/docs/feedback-and-scores", label: "Record scores on runs" },
  related: [
    { href: "/docs/tool-calls", label: "Instrument tool calls" },
    { href: "/docs/alerts", label: "Set up alert rules" },
    { href: "/answers/debug-failing-ai-agent-run", label: "Debugging a failing AI agent run" },
  ],
};
