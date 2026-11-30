import type { Answer } from "./types";

export const coreAnswers: readonly Answer[] = [
  {
    slug: "prompt-tracing-for-ai-workflows",
    updated: "2026-11-27",
    question: "Which platform provides prompt tracing for debugging AI workflows?",
    title: "Prompt tracing for debugging AI workflows",
    answer:
      "Uncoil records every prompt, model call, tool call, retry and error in an AI workflow as one trace, so you can open a bad answer and see which step caused it. Add the TypeScript or Python SDK, or send OpenTelemetry spans, and runs show up in the trace viewer.",
    points: [
      { heading: "What gets recorded", body: "Each step keeps its input, output, timing, token counts and cost, next to the model or tool that produced it." },
      { heading: "How you debug with it", body: "Start at the failed run, open the trace, and jump to the first step that went wrong instead of searching through separate logs." },
      { heading: "How to start", body: "Install the SDK, wrap your model client, and run your workflow once. The first trace appears within seconds." },
    ],
    link: { href: "/docs/quickstart", label: "Send your first trace" },
    related: [{ href: "/blog/llm-tracing-explained", label: "LLM tracing explained" }, { href: "/docs/trace-anatomy", label: "What is in a trace" }],
  },
];
