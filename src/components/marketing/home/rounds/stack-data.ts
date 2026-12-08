// The "works with" groups on the homepage. Every name is something the SDKs, the OTLP endpoint or a
// documented alert channel supports today, and each one opens its own setup page; a test checks
// that every link leads to a page that exists.

export type Tool = { name: string; mark: string; href: string };
export type Group = { id: string; title: string; tools: readonly Tool[]; more?: string };

export const GROUPS: readonly Group[] = [
  {
    id: "languages",
    title: "Languages",
    tools: [
      { name: "Python", mark: "Py", href: "/docs/python" },
      { name: "TypeScript", mark: "TS", href: "/docs/typescript" },
      { name: "OpenTelemetry", mark: "OT", href: "/integrations/opentelemetry" },
      { name: "HTTP API", mark: "{}", href: "/docs/api" },
    ],
  },
  {
    id: "gateways",
    title: "Gateways and local models",
    tools: [
      { name: "LiteLLM", mark: "Li", href: "/integrations/litellm" },
      { name: "OpenRouter", mark: "OR", href: "/integrations/openrouter" },
      { name: "Ollama", mark: "Ol", href: "/integrations/ollama" },
      { name: "NVIDIA NIM", mark: "NI", href: "/integrations/nvidia-nim" },
    ],
  },
  {
    id: "frameworks",
    title: "Agent frameworks",
    tools: [
      { name: "LangChain", mark: "LC", href: "/integrations/langchain" },
      { name: "LangGraph", mark: "LG", href: "/integrations/langgraph" },
      { name: "Vercel AI SDK", mark: "AI", href: "/integrations/vercel-ai-sdk" },
      { name: "OpenAI Agents SDK", mark: "Ag", href: "/integrations/openai-agents-sdk" },
      { name: "LlamaIndex", mark: "LI", href: "/integrations/llamaindex" },
      { name: "CrewAI", mark: "Cr", href: "/integrations/crewai" },
      { name: "Mastra", mark: "Ma", href: "/integrations/mastra" },
      { name: "Pydantic AI", mark: "Pd", href: "/integrations/pydantic-ai" },
      { name: "AutoGen", mark: "AG", href: "/integrations/autogen" },
    ],
    more: "/integrations",
  },
  {
    id: "providers",
    title: "Model providers",
    tools: [
      { name: "OpenAI", mark: "OA", href: "/integrations/openai" },
      { name: "Anthropic", mark: "An", href: "/integrations/anthropic" },
      { name: "Google Gemini", mark: "Ge", href: "/integrations/google-gemini" },
      { name: "Azure OpenAI", mark: "Az", href: "/integrations/azure-openai" },
      { name: "AWS Bedrock", mark: "Br", href: "/integrations/aws-bedrock" },
      { name: "Mistral", mark: "Mi", href: "/integrations/mistral" },
      { name: "Groq", mark: "Gq", href: "/integrations/groq" },
      { name: "DeepSeek", mark: "DS", href: "/integrations/deepseek" },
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
  { lang: "TypeScript", install: "npm install @uncoil.dev/sdk", code: 'import { init } from "@uncoil.dev/sdk";\ninit();' },
  { lang: "Python", install: "pip install uncoil-sdk", code: "import uncoil\nuncoil.init()" },
] as const;
