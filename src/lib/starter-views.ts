import { encodeValues } from "@/components/dashboard/tracing/facet-filter";

/** Step types that count as a model call; the SDKs and importers spell them several ways. */
const LLM_STEP_TYPES = ["llm", "llm_call", "generation", "chat"];

export type StarterView = { id: string; name: string; hint: string; query: Record<string, string> };

/** Ready-made Tracing filters shown above the user's own saved views. They are plain filters, nothing is stored. */
export const STARTER_VIEWS: StarterView[] = [
  { id: "errors", name: "Errors", hint: "Every run with an error", query: { status: "error" } },
  {
    id: "llm-errors",
    name: "LLM errors",
    hint: "Runs with an error and a model call",
    query: { status: "error", spanType: encodeValues(LLM_STEP_TYPES) },
  },
];
