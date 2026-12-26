// The "does it work with my stack?" picker: for each stack, the code that turns tracing on and what
// one run then records. Every snippet follows the SDK READMEs (packages/ts-sdk, packages/python-sdk)
// and the public API docs; a test keeps each one tied to the calls those READMEs document.

import { TOOL_LINKS } from "./links.ts";

export type Lang = "ts" | "py" | "sh";
export const LANG_LABEL: Record<Lang, string> = { ts: "TypeScript", py: "Python", sh: "HTTP" };

export type Stack = { id: string; name: string; href: string; gets: string; code: Partial<Record<Lang, string>> };

const INIT_TS = 'import { init } from "@uncoil.dev/sdk";\n\n// Once, at startup.\ninit();';
const INIT_PY = "import uncoil\n\n# Once, at startup.\nuncoil.init()";

export const STACKS: readonly Stack[] = [
  {
    id: "openai",
    name: "OpenAI",
    href: TOOL_LINKS.OpenAI,
    gets: "Every call is traced with its model, input, output, tokens and latency. No client wrapping.",
    code: { ts: INIT_TS, py: INIT_PY },
  },
  {
    id: "anthropic",
    name: "Anthropic",
    href: TOOL_LINKS.Anthropic,
    gets: "Every messages call is traced the same way, with nothing else in your code to change.",
    code: { ts: INIT_TS, py: INIT_PY },
  },
  {
    id: "langgraph",
    name: "LangChain / LangGraph",
    href: TOOL_LINKS.LangChain,
    gets: "Graph, node, tool, retriever and model steps keep their parent, so a run reads as a tree.",
    code: {
      ts: 'import { UncoilLangGraphHandler } from "@uncoil.dev/sdk";\n\n// One reusable handler in the invocation config.\nawait graph.invoke(input, { callbacks: [new UncoilLangGraphHandler()] });',
      py: "import uncoil\n\n# Once, at startup. LangChain and LangGraph calls are traced.\nuncoil.init()",
    },
  },
  {
    id: "vercel",
    name: "Vercel AI SDK",
    href: TOOL_LINKS["Vercel AI SDK"],
    gets: "Model calls go through one middleware; wrap your tools and each tool call is a step too.",
    code: {
      ts: 'import { openai } from "@ai-sdk/openai";\nimport { wrapLanguageModel } from "ai";\nimport { uncoilMiddleware, traceTools } from "@uncoil.dev/sdk";\nconst model = wrapLanguageModel({ model: openai("gpt-6.2-sol"), middleware: uncoilMiddleware() as never });\nconst tools = traceTools({ searchDocs, sendEmail });',
    },
  },
  {
    id: "otel",
    name: "OpenTelemetry",
    href: TOOL_LINKS.OpenTelemetry,
    gets: "Already emitting spans? Point an OTLP HTTP exporter at Uncoil with your project key.",
    code: {
      sh: 'curl -X POST https://eu.cloud.uncoil.dev/api/otel \\\n  -H "Authorization: Bearer $UNCOIL_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"resourceSpans":[...]}\'',
    },
  },
];

/** The languages a stack has code for, in the order the tabs show them. */
export const langsOf = (s: Stack) => (["ts", "py", "sh"] as const).filter((l) => s.code[l]);
