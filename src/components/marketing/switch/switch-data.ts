/** The four moves, in order, with the day each one happens on the shared week. */
export const MOVES = [
  {
    day: 0,
    title: "Make a project",
    body: "Create an Uncoil project and copy its API key. It takes about a minute.",
  },
  {
    day: 0,
    title: "Add Uncoil",
    body: "Add the Uncoil SDK, or point your OpenTelemetry exporter at Uncoil. Leave your old tool on.",
  },
  {
    day: 1,
    title: "Check a run",
    body: "Run your agent. Check that every run shows its model calls, tool calls, cost and errors.",
  },
  {
    day: 7,
    title: "Turn the old one off",
    body: "After a week of matching results, remove the old tool.",
  },
] as const;

/** The week the timeline spans: day 0 to day 7. */
export const WEEK = 7;

export type CodeTab = {
  id: string;
  label: string;
  file: string;
  from: string;
  before: string;
  after: string;
  note: string;
};

/** What changes in code. Each "after" follows the SDK READMEs and the OpenTelemetry docs page. */
export const CODE_TABS: readonly CodeTab[] = [
  {
    id: "otel",
    label: "OpenTelemetry",
    file: ".env",
    from: "your current OTLP backend",
    before:
      "OTEL_EXPORTER_OTLP_ENDPOINT=https://old-tool.example/otlp\nOTEL_EXPORTER_OTLP_HEADERS=Authorization=<old key>",
    after:
      "OTEL_EXPORTER_OTLP_ENDPOINT=https://eu.cloud.uncoil.dev/api/otel\nOTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer <uncoil key>",
    note: "Uncoil takes OTLP over HTTP as JSON. Use the full address as the endpoint and do not add /v1/traces.",
  },
  {
    id: "ts",
    label: "TypeScript",
    file: "agent.ts",
    from: "Langfuse, as an example",
    before:
      'import { Langfuse } from "langfuse";\n\nconst tracer = new Langfuse();',
    after:
      'import { init } from "@uncoil.dev/sdk";\n\n// Once, at startup.\ninit();',
    note: "OpenAI, Anthropic and LangChain calls are traced from there, with no client wrapping.",
  },
  {
    id: "py",
    label: "Python",
    file: "agent.py",
    from: "Langfuse, as an example",
    before: "from langfuse import Langfuse\n\ntracer = Langfuse()",
    after: "import uncoil\n\n# Once, at startup.\nuncoil.init()",
    note: "Run it next to your current tool for a week, then delete the old import.",
  },
];

/** Lines of `after` that are not in `before`: what you actually type. */
export function changedLines(tab: CodeTab) {
  const old = new Set(tab.before.split("\n"));
  return tab.after
    .split("\n")
    .filter(
      (l) =>
        l.trim() &&
        !l.trim().startsWith("//") &&
        !l.trim().startsWith("#") &&
        !old.has(l),
    ).length;
}

/** The docs guide for moving from a proxy that logs model calls to SDK tracing. */
export const MIGRATION_GUIDE_HREF = "/docs/migrate-from-proxy-logging";

/** How a tool's history comes along: imported from an export, or kept where it is. */
export type History = "import" | "soon" | "keep";

export type MoveTool = {
  slug: string;
  name: string;
  live: string;
  history: History;
  historyText: string;
  guide: string;
  compare?: string;
};

/**
 * The tools people move from, each with its docs guide. Every line follows that guide: which
 * exports `uncoil import` reads, and which history stays behind.
 */
export const TOOLS: readonly MoveTool[] = [
  {
    slug: "langfuse",
    name: "Langfuse",
    live: "Point your OTLP exporter at Uncoil, or add the SDK.",
    history: "soon",
    historyText: "Import an observations export",
    guide: "/docs/migrate-from-langfuse",
    compare: "/compare/langfuse",
  },
  {
    slug: "langsmith",
    name: "LangSmith",
    live: "Add the SDK next to LangSmith.",
    history: "soon",
    historyText: "Import a runs export",
    guide: "/docs/migrate-from-langsmith",
    compare: "/compare/langsmith",
  },
  {
    slug: "helicone",
    name: "Helicone",
    live: "Add the SDK and keep the proxy for a week.",
    history: "import",
    historyText: "Import a JSONL request export",
    guide: "/docs/migrate-from-helicone",
    compare: "/compare/helicone",
  },
  {
    slug: "portkey",
    name: "Portkey",
    live: "Add the SDK next to the gateway.",
    history: "import",
    historyText: "Import a log export",
    guide: "/docs/migrate-from-portkey",
  },
  {
    slug: "agentops",
    name: "AgentOps",
    live: "Swap agentops.init and its decorators.",
    history: "keep",
    historyText: "Keep trace files as an archive",
    guide: "/docs/migrate-from-agentops",
    compare: "/compare/agentops",
  },
  {
    slug: "honeyhive",
    name: "HoneyHive",
    live: "Add a second exporter to the spans you already make.",
    history: "keep",
    historyText: "Save what you want before switching off",
    guide: "/docs/migrate-from-honeyhive",
  },
  {
    slug: "proxy",
    name: "A logging proxy",
    live: "Wrap the client, keep the proxy for a week.",
    history: "import",
    historyText: "Import gateway logs",
    guide: MIGRATION_GUIDE_HREF,
  },
  {
    slug: "opentelemetry",
    name: "OpenTelemetry",
    live: "Change the endpoint and the key.",
    history: "keep",
    historyText: "Stays in your old backend",
    guide: "/integrations/opentelemetry",
  },
];

/** What the history import keeps, each with the part of the real trace it points at (picture pixels). */
export const IMPORT_NOTES = [
  {
    title: "One run per trace",
    text: "Steps that share a trace id become one run.",
    mark: { x: 14, y: 228, w: 300, h: 84 },
  },
  {
    title: "The tree stays",
    text: "Each step keeps its parent, so the nesting reads as before.",
    mark: { x: 30, y: 318, w: 560, h: 370 },
  },
  {
    title: "Model and tokens",
    text: "Model, input, output and tokens come with each call.",
    mark: { x: 74, y: 322, w: 450, h: 76 },
  },
] as const;
