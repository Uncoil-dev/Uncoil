/** The integrations page questions: shown in its FAQ and sent as its FAQ structured data. */
export const integrationFaqs = [
  { q: "Which AI agent frameworks does Uncoil work with?", a: "Tools that send OpenTelemetry over HTTP can send their traces to our endpoint. What you see depends on what the tool puts in its spans. LangChain, CrewAI, LlamaIndex, AutoGen, Mastra, Pydantic AI, Agno and the OpenAI Agents SDK are covered through the Python and TypeScript SDKs or OTel instrumentation." },
  { q: "Do I need to change my agent code to trace it?", a: "Usually a few lines: install the SDK, set a project key and wrap the client or add the OTel exporter. Provider calls such as OpenAI and Anthropic record model, latency, tokens and cost automatically." },
  { q: "Can I send traces from an OpenTelemetry setup I already have?", a: "Yes. Point an OTLP HTTP exporter (protobuf or JSON) at Uncoil with your project key. See the ingest reference in the docs for the endpoint and headers." },
  { q: "Does Uncoil send alerts to Slack?", a: "Yes. Project alerts can post failures and threshold breaches to a validated Slack webhook." },
  { q: "What if my tool is not listed?", a: "If it can send OpenTelemetry over HTTP, point it at our endpoint. Otherwise use the contact page to request an adapter." },
] as const;
