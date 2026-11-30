import type { Answer } from "../types";

export const sampleAgentTraces: Answer = {
  slug: "sample-agent-traces-in-production",
  question: "Should I trace every agent run in production or sample?",
  title: "Tracing every agent run or sampling",
  answer:
    "Start by tracing every run. Lower the sample rate only when volume or cost grows, and keep failed runs either way: the Uncoil SDKs keep spans that report an error even when their run was not sampled.",
  steps: [
    { heading: "Start at full rate", body: "Leave sampling off while traffic is small, so every run is there when you need to debug one." },
    { heading: "Lower the rate when volume grows", body: "Set sampleRate (TypeScript) or sample_rate (Python), for example 0.1 to record about 1 in 10 runs. Each run is kept or dropped whole, so a recorded trace is never missing steps." },
    { heading: "Keep failed runs", body: "Errors are kept by default. Leave keepErrors (TypeScript) or keep_errors (Python) on, so sampling never hides the runs you most want to see." },
    { heading: "Tag by release", body: "Set release on the client, or let it fall back to the deploy commit, so you can compare sampled traffic before and after a change." },
  ],
  table: {
    caption: "What each sample rate keeps and what you lose",
    columns: ["Rate", "Recorded", "What you lose"],
    rows: [
      ["1", "Every run", "Nothing"],
      ["0.5", "About 1 in 2 runs", "Half of the successful runs; failed runs are still kept"],
      ["0.1", "About 1 in 10 runs", "Most successful runs, so rare slow or costly cases may not appear"],
      ["0.01", "About 1 in 100 runs", "Almost all successful runs; counts become rough estimates"],
    ],
  },
  points: [
    { heading: "Failures stay visible", body: "With keepErrors or keep_errors on, a failing span is recorded even when its run was not sampled." },
    { heading: "Sampling does not lift plan limits", body: "A lower rate sends fewer runs, but a project that has reached its plan limit still reports a plan limit error until data is saved again." },
  ],
  link: { href: "/docs/typescript", label: "TypeScript SDK docs" },
  related: [
    { href: "/docs/python", label: "Python SDK docs" },
    { href: "/answers/track-ai-agent-costs", label: "Tracking AI agent costs" },
    { href: "/answers/debug-failing-ai-agent-run", label: "Debugging a failing agent run" },
  ],
};
