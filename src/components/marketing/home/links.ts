// Where the homepage body leads. Paths only: the components wrap app routes with appHref().

/** The page behind each name in the integrations band; a name with no page of its own goes to /integrations. */
export const INTEGRATION_LINKS: Readonly<Record<string, string>> = {
  OpenAI: "/integrations/openai",
  Anthropic: "/integrations/anthropic",
  "Vercel AI SDK": "/integrations/vercel-ai-sdk",
  LangChain: "/integrations/langchain",
  LangGraph: "/integrations/langgraph",
  OpenTelemetry: "/integrations/opentelemetry",
  TypeScript: "/docs/typescript",
  Python: "/docs/python",
  HTTP: "/docs/api",
};

export type Destination = { href: string; label: string };

/** The page that proves each "what you get" card, and what its link says. */
export const KIT_LINKS: Readonly<Record<string, Destination>> = {
  steps: { href: "/product/trace-viewer", label: "See the trace viewer" },
  alerts: { href: "/product/failures", label: "See failure alerts" },
  secrets: { href: "/security", label: "Read how it is secured" },
  search: { href: "/demo/project/tracing", label: "Try search in the demo" },
};

export const BREAK_LINKS: readonly Destination[] = [
  { href: "/product/trace-viewer", label: "See the trace viewer" },
  { href: "/demo/project", label: "Open the live demo" },
];

export const FIX_LINK: Destination = { href: "/product/cost-dashboard", label: "See the cost dashboard" };

export const SETUP_LINK: Destination = { href: "/docs/quickstart", label: "Read the quickstart" };

/** Paths that live on the app host rather than the marketing site. */
export const isAppPath = (href: string) => href.startsWith("/demo/");

/** Every destination the homepage body adds, for the test that checks each one exists. */
export function homeDestinations(): string[] {
  return [
    ...Object.values(INTEGRATION_LINKS),
    ...Object.values(KIT_LINKS).map((l) => l.href),
    ...BREAK_LINKS.map((l) => l.href),
    FIX_LINK.href,
    SETUP_LINK.href,
  ];
}
