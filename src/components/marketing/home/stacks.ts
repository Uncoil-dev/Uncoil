// The stacks the homepage's "does it work with my stack" section shows. Every sample is copied
// from the setup guide it links to (src/lib/seo-pages.ts and src/lib/integration-guides.ts) or
// from the SDK READMEs, cut to its first lines only, never reworded; story.test.ts checks each
// line against the guide so a changed guide fails the test instead of drifting from the page.

export type Stack = {
  id: string;
  name: string;
  language: "TypeScript" | "Python" | "Shell";
  /** The install command the guide gives for this stack, or "" when no package is needed. */
  install: string;
  code: string;
  /** The setup guide at /integrations/<slug>, which carries the full steps. */
  slug: string;
  /** One sentence from the guide about what is recorded. */
  note: string;
};

export const STACKS: readonly Stack[] = [
  {
    id: "openai",
    name: "OpenAI",
    language: "TypeScript",
    install: "npm install @uncoil.dev/sdk",
    code: `import OpenAI from "openai";
import { wrapOpenAI } from "@uncoil.dev/sdk";

const openai = wrapOpenAI(new OpenAI());`,
    slug: "openai",
    note: "Each request becomes a step with model, tokens, latency, cost and any error. Your request and response pass through unchanged.",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    language: "Python",
    install: "pip install 'uncoil-sdk[openai,anthropic,langgraph]'",
    code: `import uncoil
from anthropic import Anthropic

anthropic = uncoil.wrap_anthropic(Anthropic())`,
    slug: "anthropic",
    note: "Messages, tool use and streamed responses are recorded as steps with tokens, latency and cost. Existing calls keep their response types and errors.",
  },
  {
    id: "langchain",
    name: "LangChain",
    language: "Python",
    install: `pip install "uncoil-sdk[langgraph]" langchain-core`,
    code: `import uncoil

uncoil.init()  # once, at startup

chain.invoke({"question": "What changed in the last release?"})`,
    slug: "langchain",
    note: "Every chain, model call and tool call becomes a step in one run. LangGraph uses the same handler.",
  },
  {
    id: "vercel",
    name: "Vercel AI SDK",
    language: "TypeScript",
    install: "npm install @uncoil.dev/sdk ai @ai-sdk/openai zod",
    code: `import { wrapLanguageModel } from "ai";
import { openai } from "@ai-sdk/openai";
import { traceAgent, uncoilMiddleware } from "@uncoil.dev/sdk";

const model = wrapLanguageModel({
  model: openai("gpt-4o-mini"),
  middleware: uncoilMiddleware(),
});`,
    slug: "vercel-ai-sdk",
    note: "Every generateText and streamText call becomes a step in one run, with tokens and time to first token.",
  },
  {
    id: "crewai",
    name: "CrewAI",
    language: "Python",
    install: "pip install uncoil-sdk crewai",
    code: `import uncoil

uncoil.init()  # once, at startup

@uncoil.trace_agent(name="research-crew")
def run_crew(topic: str):
    return crew.kickoff(inputs={"topic": topic})`,
    slug: "crewai",
    note: "One run per crew kickoff. Each agent's model calls join it, with tokens and time.",
  },
  {
    id: "otel",
    name: "OpenTelemetry",
    language: "Shell",
    install: "",
    code: `# Standard OpenTelemetry exporter settings: OTLP over HTTP with JSON, authenticated with a project API key.
export OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=https://eu.cloud.uncoil.dev/api/otel
export OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%20uncoil_sk_live_...
export OTEL_EXPORTER_OTLP_PROTOCOL=http/json`,
    slug: "opentelemetry",
    note: "Any OTLP-compatible span is accepted, so any library that exports OpenTelemetry works without an SDK.",
  },
];

/** Setup guides for stacks the SDKs cover but the tabs do not show, from the integrations page. */
export const MORE_GUIDES = [
  { name: "LlamaIndex", slug: "llamaindex" },
  { name: "AutoGen", slug: "autogen" },
  { name: "Mastra", slug: "mastra" },
  { name: "Pydantic AI", slug: "pydantic-ai" },
  { name: "OpenAI Agents SDK", slug: "openai-agents-sdk" },
  { name: "Next.js", slug: "nextjs" },
] as const;
