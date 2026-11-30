import type { Answer } from "../types";

export const switchTracingTools: Answer = {
  slug: "switch-ai-agent-tracing-tools",
  question: "How do I move from another tracing tool without rewriting my code?",
  title: "Moving from another tracing tool",
  answer:
    "You do not need a big migration. Send traces to Uncoil while your current tool keeps running, compare a few runs, then remove the old setup. If your tool exports OpenTelemetry over HTTP, you can often keep your code and change only the endpoint and key.",
  steps: [
    { heading: "Run both side by side", body: "Create an Uncoil project and copy its API key. Leave your current tool switched on so nothing changes for you while you check the new traces." },
    { heading: "Add init()", body: "Add the Uncoil SDK (TypeScript or Python) and call init() once at startup, which traces OpenAI and Anthropic client calls. For other libraries, point an OpenTelemetry exporter at Uncoil. Your agent code stays as it is." },
    { heading: "Compare a few runs", body: "Run your agent and check that each run shows its model calls, tool calls, cost and errors. The docs suggest comparing about a week of runs before you decide." },
    { heading: "Remove the old setup", body: "Once the results match, turn the old tool off. Export anything you still need first." },
  ],
  points: [
    { heading: "Not in your request path", body: "Uncoil receives traces after the work is done, so running it next to another tool does not add a hop to your requests." },
    { heading: "OpenTelemetry setups", body: "If your current setup exports OTLP over HTTP, most setups only change the endpoint and the project API key." },
    { heading: "Old traces can follow", body: "The Ingestion API can import old traces with their original dates. Your plan's retention still applies, so older data does not stay." },
    { heading: "What does not move", body: "Datasets, prompts and scores have no bulk import, so recreate the important ones. Keep the old tool read-only for as long as you want the rest of its history." },
  ],
  link: { href: "/switch", label: "Switch to Uncoil" },
  related: [
    { href: "/docs/switching", label: "Move to Uncoil from another tool" },
    { href: "/integrations/opentelemetry", label: "OpenTelemetry integration" },
  ],
};
