import { integrationPages } from "@/lib/seo-pages";
import type { ArtName } from "@/components/marketing/home/rounds/stack-art";

/** The groups the stack finder sorts tools into, each with its own pixel icon. */
export const GROUPS = [
  { id: "frameworks", label: "Agent frameworks", art: "agent" },
  { id: "models", label: "Model providers", art: "model" },
  { id: "standards", label: "SDKs and standards", art: "spans" },
  { id: "alerts", label: "Alerts", art: "bell" },
  { id: "coding", label: "Coding agents", art: "terminal" },
] as const satisfies readonly { id: string; label: string; art: ArtName }[];

export type GroupId = (typeof GROUPS)[number]["id"];
export type Tile = { name: string; href: string; group: GroupId };

/** Which group each setup guide page belongs to. A guide missing here fails the stack test. */
export const PAGE_GROUP: Record<string, GroupId> = {
  langchain: "frameworks",
  langgraph: "frameworks",
  crewai: "frameworks",
  llamaindex: "frameworks",
  autogen: "frameworks",
  mastra: "frameworks",
  "pydantic-ai": "frameworks",
  "openai-agents-sdk": "frameworks",
  "vercel-ai-sdk": "frameworks",
  dspy: "frameworks",
  haystack: "frameworks",
  "semantic-kernel": "frameworks",
  smolagents: "frameworks",
  agno: "frameworks",
  openai: "models",
  anthropic: "models",
  "google-gemini": "models",
  "azure-openai": "models",
  "aws-bedrock": "models",
  groq: "models",
  "nvidia-nim": "models",
  ollama: "models",
  litellm: "models",
  openrouter: "models",
  deepseek: "models",
  mistral: "models",
  opentelemetry: "standards",
  nextjs: "standards",
};

/** Ways in that have no page of their own, each linked to the docs page that covers it. */
const EXTRAS: readonly Tile[] = [
  { name: "Python SDK", href: "/docs/python", group: "standards" },
  { name: "TypeScript SDK", href: "/docs/typescript", group: "standards" },
  { name: "HTTP API", href: "/docs/api", group: "standards" },
  { name: "OpenLLMetry", href: "/docs/integrations", group: "standards" },
  { name: "Slack", href: "/docs/alerts", group: "alerts" },
  { name: "Microsoft Teams", href: "/docs/alerts", group: "alerts" },
  { name: "Discord", href: "/docs/alerts", group: "alerts" },
  { name: "Webhooks", href: "/docs/alerts", group: "alerts" },
  { name: "Claude Code", href: "/docs/claude-code-observability", group: "coding" },
  { name: "Codex", href: "/docs/coding-agent-plugins", group: "coding" },
  { name: "OpenCode", href: "/docs/coding-agent-plugins", group: "coding" },
  { name: "Docs MCP server", href: "/docs/mcp-server", group: "coding" },
];

/** Every tile in the finder: the setup guides first, in group order, then the docs-only ways in. */
export const TILES: readonly Tile[] = GROUPS.flatMap((g) => [
  ...integrationPages.filter((p) => PAGE_GROUP[p.slug] === g.id).map((p) => ({ name: p.name, href: `/integrations/${p.slug}`, group: g.id })),
  ...EXTRAS.filter((t) => t.group === g.id),
]);

/** Case- and punctuation-blind match, so "nextjs", "next.js" and "Next" all find Next.js. */
const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export function matches(tile: Tile, query: string, group: GroupId | "all") {
  if (group !== "all" && tile.group !== group) return false;
  const q = fold(query);
  return !q || fold(tile.name).includes(q);
}
