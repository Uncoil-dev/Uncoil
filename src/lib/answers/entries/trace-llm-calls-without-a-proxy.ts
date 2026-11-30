import type { Answer } from "../types";

export const traceWithoutProxy: Answer = {
  slug: "trace-llm-calls-without-a-proxy",
  updated: "2026-11-29",
  question: "Can I trace LLM calls without routing them through a proxy?",
  title: "Tracing LLM calls without a proxy",
  answer:
    "Yes. Uncoil's SDKs wrap your model client inside your own code, so each call still goes straight to the provider. Uncoil records a copy of the call after it happens, and an Uncoil outage never stops your agent.",
  table: {
    caption: "Proxy logging compared with in-code tracing",
    columns: ["Question", "Logging proxy", "In-code tracing"],
    rows: [
      ["Where requests go", "Through the proxy, then to the provider", "Straight to the provider"],
      ["If the tracing service is down", "Calls can fail or slow down", "Calls work; the SDK logs a warning"],
      ["What is recorded", "Each model request on its own", "The whole run: model calls, tool calls and your own steps, in order"],
      ["Setup", "Change the base URL and add headers", "Wrap the client or call init() once"],
    ],
  },
  points: [
    { heading: "Whole runs, not single requests", body: "Because the SDK runs in your process, it can group model calls, tool calls and your own steps into one trace, so you see which step led to a failure." },
    { heading: "Keep your gateway if you use one", body: "If a gateway handles routing or fallbacks for you, keep it. Point the wrapped client at the gateway and Uncoil still traces each call." },
    { heading: "Fails open", body: "Telemetry errors never throw into your agent. They show up as an Uncoil Warning line in your logs." },
  ],
  link: { href: "/docs/quickstart", label: "Send your first trace" },
  related: [
    { href: "/compare/helicone", label: "Uncoil and Helicone" },
    { href: "/integrations/litellm", label: "Trace LiteLLM proxy traffic" },
    { href: "/docs/troubleshooting", label: "Troubleshooting" },
  ],
};
