import { comparisons } from "@/lib/seo-pages";

/** The four moves, in order, with the day each one happens on the shared week. */
export const MOVES = [
  { day: 0, title: "Make a project", body: "Create an Uncoil project and copy its API key. It takes about a minute." },
  { day: 0, title: "Add Uncoil", body: "Add the Uncoil SDK, or point your OpenTelemetry exporter at Uncoil. Leave your old tool on." },
  { day: 1, title: "Check a run", body: "Run your agent. Check that every run shows its model calls, tool calls, cost and errors." },
  { day: 7, title: "Turn the old one off", body: "After a week of matching results, remove the old tool." },
] as const;

/** The week the timeline spans: day 0 to day 7. */
export const WEEK = 7;

export type CodeTab = { id: string; label: string; file: string; before: string; after: string; note: string };

/** What changes in code. Each "after" follows the SDK READMEs and the OpenTelemetry docs page. */
export const CODE_TABS: readonly CodeTab[] = [
  {
    id: "otel",
    label: "OpenTelemetry",
    file: ".env",
    before: "OTEL_EXPORTER_OTLP_ENDPOINT=https://old-tool.example/otlp\nOTEL_EXPORTER_OTLP_HEADERS=Authorization=<old key>",
    after: "OTEL_EXPORTER_OTLP_ENDPOINT=https://eu.cloud.uncoil.dev/api/otel\nOTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer <uncoil key>",
    note: "Uncoil takes OTLP over HTTP as JSON. Use the full address as the endpoint and do not add /v1/traces.",
  },
  {
    id: "ts",
    label: "TypeScript",
    file: "agent.ts",
    before: 'import { Langfuse } from "langfuse";\n\nconst tracer = new Langfuse();',
    after: 'import { init } from "@uncoil.dev/sdk";\n\n// Once, at startup.\ninit();',
    note: "OpenAI, Anthropic and LangChain calls are traced from there, with no client wrapping.",
  },
  {
    id: "py",
    label: "Python",
    file: "agent.py",
    before: "from langfuse import Langfuse\n\ntracer = Langfuse()",
    after: "import uncoil\n\n# Once, at startup.\nuncoil.init()",
    note: "Run it next to your current tool for a week, then delete the old import.",
  },
];

/** The guides for the tools people move from, taken from the comparison data. */
export function moveGuides() {
  return (["langfuse", "langsmith", "helicone"] as const)
    .map((slug) => comparisons.find((c) => c.slug === slug))
    .filter((c) => c !== undefined)
    .map((c) => ({ slug: c.slug, name: c.name, steps: c.switching ?? [] }));
}
