// The "works with" groups on the homepage. Every name is something the SDKs, the OTLP endpoint or a
// documented alert channel supports today. Each one opens an
// indexed setup page, and a test checks that every link leads to a page in the sitemap.

export type Tool = { name: string; mark: string; href: string };
export type Group = { id: string; title: string; tools: readonly Tool[]; more?: string };

export const GROUPS: readonly Group[] = [
  {
    id: "languages",
    title: "Languages",
    tools: [
      { name: "Python", mark: "Py", href: "/docs/python" },
      { name: "TypeScript", mark: "TS", href: "/docs/typescript" },
      { name: "OpenTelemetry", mark: "OT", href: "/docs/integrations" },
      { name: "HTTP API", mark: "{}", href: "/docs/api" },
    ],
  },
  {
    id: "gateways",
    title: "Gateways and local models",
    tools: [
      { name: "LiteLLM", mark: "Li", href: "/docs/integrations" },
      { name: "OpenRouter", mark: "OR", href: "/docs/provider-integrations" },
      { name: "Ollama", mark: "Ol", href: "/integrations" },
      { name: "NVIDIA NIM", mark: "NI", href: "/integrations" },
    ],
  },
  {
    id: "frameworks",
    title: "Agent frameworks",
    tools: [
      { name: "LangChain", mark: "LC", href: "/docs/integrations" },
      { name: "LangGraph", mark: "LG", href: "/integrations/langgraph" },
      { name: "Vercel AI SDK", mark: "AI", href: "/integrations/vercel-ai-sdk" },
      { name: "OpenAI Agents SDK", mark: "Ag", href: "/integrations/openai-agents-sdk" },
      { name: "LlamaIndex", mark: "LI", href: "/integrations/llamaindex" },
      { name: "CrewAI", mark: "Cr", href: "/integrations/crewai" },
      { name: "Mastra", mark: "Ma", href: "/docs/mastra" },
      { name: "Pydantic AI", mark: "Pd", href: "/integrations/pydantic-ai" },
      { name: "AutoGen", mark: "AG", href: "/integrations/autogen" },
    ],
    more: "/integrations",
  },
  {
    id: "providers",
    title: "Model providers",
    tools: [
      { name: "OpenAI", mark: "OA", href: "/docs/provider-integrations" },
      { name: "Anthropic", mark: "An", href: "/docs/provider-integrations" },
      { name: "Google Gemini", mark: "Ge", href: "/docs/provider-integrations" },
      { name: "Azure OpenAI", mark: "Az", href: "/integrations" },
      { name: "AWS Bedrock", mark: "Br", href: "/integrations" },
      { name: "Mistral", mark: "Mi", href: "/docs/provider-integrations" },
      { name: "Groq", mark: "Gq", href: "/docs/provider-integrations" },
      { name: "DeepSeek", mark: "DS", href: "/integrations" },
    ],
  },
  {
    id: "coding",
    title: "Coding agents",
    tools: [
      { name: "Claude Code", mark: "CC", href: "/docs/claude-code-observability" },
      { name: "Codex", mark: "Cx", href: "/docs/coding-agent-plugins" },
      { name: "OpenCode", mark: "OC", href: "/docs/coding-agent-plugins" },
    ],
  },
  {
    id: "alerts",
    title: "Alerts go to",
    tools: [
      { name: "Slack", mark: "Sl", href: "/docs/alerts" },
      { name: "Microsoft Teams", mark: "MT", href: "/docs/alerts" },
      { name: "Discord", mark: "Di", href: "/docs/alerts" },
      { name: "Webhooks", mark: "Wh", href: "/docs/alerts" },
    ],
  },
];

/** The two lines that turn tracing on, as the SDK READMEs give them. */
export const START = [
  { lang: "TypeScript", install: "npm install \"@uncoil.dev/sdk\"", code: 'import { init } from "@uncoil.dev/sdk";\ninit();' },
  { lang: "Python", install: "pip install uncoil-sdk", code: "import uncoil\nuncoil.init()" },
] as const;
