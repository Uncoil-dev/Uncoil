// Where the things the homepage names lead, kept as data so a test can check that every target
// is a page that exists.

export type HomeLink = { href: string; label: string };

/** Each name in the "works with" strip, to the page that shows how to set it up. */
export const TOOL_LINKS = {
  OpenAI: "/docs/provider-integrations",
  Anthropic: "/docs/provider-integrations",
  "Vercel AI SDK": "/integrations/nextjs",
  LangChain: "/integrations/langchain",
  LangGraph: "/docs/provider-integrations",
  OpenTelemetry: "/docs/integrations",
  TypeScript: "/docs/typescript",
  Python: "/docs/python",
  HTTP: "/docs/api",
} as const;

export const TOOLS = Object.keys(TOOL_LINKS) as (keyof typeof TOOL_LINKS)[];

/** Each "what you get" card, by its inventory id. */
export const KIT_LINKS: Record<string, string> = {
  steps: "/product/trace-viewer",
  alerts: "/docs/alerts",
  secrets: "/docs/redaction",
  search: "/product/trace-viewer",
};

/** The free log checker, at the checker itself rather than the top of its page. */
export const LOG_CHECKER = "/tools/agent-log-checker#tool";

/** The links that close a section of the story. */
export const SECTION_LINKS = {
  where: [{ href: "/product/failures", label: "How Uncoil finds the failing step" }],
  fix: [{ href: "/product/trace-viewer", label: "More on the trace viewer" }],
  kit: [{ href: "/security", label: "How your data is handled" }],
  setup: [
    { href: "/docs/quickstart", label: "Read the quickstart" },
    { href: "/docs/agent-setup", label: "Setup with a coding agent" },
  ],
} as const satisfies Record<string, readonly HomeLink[]>;

export const HOME_LINKS: readonly string[] = [
  ...Object.values(TOOL_LINKS),
  ...Object.values(KIT_LINKS),
  "/integrations",
  "/how-we-work",
  "/product/cost-dashboard",
  LOG_CHECKER,
  ...Object.values(SECTION_LINKS).flatMap((links) => links.map((l) => l.href)),
];
