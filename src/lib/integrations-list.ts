import type { Integration } from "@/components/marketing/company/integration-grid";

/** Adapters shown on the public integrations page. Each entry must be something the SDKs, the OTLP endpoint or a documented alert channel actually supports. */
export const integrations: Integration[] = [
  { name: "OpenTelemetry (OTLP)", description: "Ingest spans through OTLP over HTTP, as protobuf or JSON. Works with any OTel exporter that sends traces over HTTP.", badge: "Native", category: "Tracing" },
  { name: "OpenLLMetry", description: "Drop-in LLM observability instrumentation for OpenAI, Anthropic, Cohere, and more.", badge: "Compatible", category: "Tracing" },
  { name: "LangChain", description: "Trace LangChain agents, chains, and tool calls through the Python SDK callback handler, which `init()` registers automatically.", category: "Frameworks" },
  { name: "LangGraph", description: "Trace LangGraph graph runs, node steps and tool calls through the Python or TypeScript SDK.", category: "Frameworks" },
  { name: "CrewAI", description: "Monitor CrewAI multi-agent workflows through Python SDK instrumentation.", category: "Frameworks" },
  { name: "LlamaIndex", description: "Trace LlamaIndex queries, retrieval and agent steps through Python SDK instrumentation.", category: "Frameworks" },
  { name: "Mastra", description: "Trace Mastra agents, workflows, model calls and tools with an exporter in the TypeScript SDK.", category: "Frameworks" },
  { name: "Pydantic AI", description: "Trace Pydantic AI agent runs and tool calls through the Python SDK or OpenTelemetry.", category: "Frameworks" },
  { name: "OpenAI Agents SDK", description: "Trace agent runs, handoffs and tool calls from the OpenAI Agents SDK.", category: "Frameworks" },
  { name: "AutoGen", description: "Trace AutoGen conversations, model calls and the tools you wrap with the Python SDK, or send its OpenTelemetry spans.", category: "Frameworks" },
  { name: "OpenAI SDK", description: "Capture model, latency, tokens, and cost for every OpenAI API call automatically.", category: "Providers" },
  { name: "Anthropic SDK", description: "Trace Claude model calls, including streaming, with model, latency, tokens and cost.", category: "Providers" },
  { name: "Vercel AI SDK", description: "Trace streaming calls, tool use, and multi-step generations from the Vercel AI SDK.", category: "Providers" },
  { name: "Next.js", description: "Server-side tracing for Node.js route handlers and Server Actions through the TypeScript SDK.", category: "Runtimes" },
  { name: "Python", description: "Wrap ordinary Python functions and agent runs with the Python SDK decorators for automatic span collection.", category: "Runtimes" },
  { name: "Retell", description: "Send finished Retell calls through one webhook address: the conversation, tool calls, cost, and bookings that failed.", category: "Voice" },
  { name: "Vapi", description: "Send Vapi end-of-call reports through the assistant's server URL: the conversation, tool calls, cost, and bookings that failed.", category: "Voice" },
  { name: "Slack", description: "Route alerts and failed-trace notifications into Slack channels through webhooks.", category: "Alerts" },
  { name: "Microsoft Teams", description: "Route alerts and failed-trace notifications into a Teams channel through an incoming webhook or Power Automate flow.", category: "Alerts" },
  { name: "Discord", description: "Route alerts and failed-trace notifications into a Discord channel through a webhook.", category: "Alerts" },
  { name: "Webhooks", description: "Send spans, alerts, cost thresholds, and orchestration events to any HTTP endpoint.", category: "Alerts" },
  { name: "Codex", description: "Send every Codex turn to Uncoil as a trace, with tool calls, errors and token use, through a hook-based plugin.", category: "Agent tooling" },
  { name: "OpenCode", description: "Send every OpenCode reply and its tool calls to Uncoil as a trace through a single-file plugin.", category: "Agent tooling" },
  { name: "Docs MCP Server", description: "Give AI agents and MCP-compatible clients read access to Uncoil's documentation as structured resources.", badge: "Native", category: "Agent tooling" },
];
