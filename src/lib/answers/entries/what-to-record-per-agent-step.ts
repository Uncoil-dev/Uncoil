import type { Answer } from "../types";

export const whatToRecordPerStep: Answer = {
  slug: "what-to-record-per-agent-step",
  question: "What should I record on every step of an AI agent run?",
  title: "What to record on every agent step",
  answer:
    "Record the step's name and type, its input and output, and how long it took. On model calls add the model, token counts and retry count, and on failures the error type and message. With those, a failed run can be debugged later without rerunning it.",
  steps: [
    { heading: "Name and type the step", body: "Give each span a trace name and a span type: agent, llm, tool, retrieval or span. The type drives the icon, filters and grouping in the trace graph." },
    { heading: "Capture input and output", body: "Record what went into the step and what came out. Both are serialized, redacted of obvious secrets, and capped at 10,000 characters." },
    { heading: "Add model details on model calls", body: "Set the model id, input and output tokens and the retry count on llm spans, so cost and flaky calls show up per step." },
    { heading: "Record latency and errors", body: "Keep the latency of every step, and the error type and message on any step that failed." },
  ],
  table: {
    caption: "Fields to record per step, with the span field that holds each",
    columns: ["What to record", "Span field", "Why it helps"],
    rows: [
      ["Step name", "traceName", "Tells you which step you are reading"],
      ["Step type", "spanType", "Groups agent, llm, tool and retrieval steps"],
      ["Input", "input", "Shows what the step was given"],
      ["Output", "output", "Shows what the step returned"],
      ["Model", "modelId", "Separates one model from another"],
      ["Tokens", "inputTokens, outputTokens", "Explains cost and context size"],
      ["Latency", "latencyMs", "Finds the slow step"],
      ["Error", "errorType, errorMessage", "Tells a provider failure from a wrong decision"],
      ["Retry count", "retryCount", "Shows steps that only passed on a retry"],
    ],
  },
  points: [
    { heading: "Only the span type is required", body: "Everything else is optional, so start with the fields above and add session, user, environment and release when you need to filter by them." },
    { heading: "Parents and runs link themselves", body: "Run and parent ids come from async context, so you rarely set them by hand." },
  ],
  link: { href: "/docs/trace-anatomy", label: "Read what is in a trace" },
  related: [
    { href: "/answers/debug-failing-ai-agent-run", label: "Debugging a failing AI agent run" },
    { href: "/answers/what-is-ai-agent-observability", label: "What is AI agent observability?" },
    { href: "/docs/tool-calls", label: "Instrument tool calls" },
  ],
};
