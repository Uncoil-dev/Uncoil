export type StripStep = { type: string; failed: boolean };
export type StripKind = "failed" | "llm" | "tool" | "other";

/** What a step looks like in the strip: a failed step wins over its kind. */
export function stripKind(step: StripStep): StripKind {
  if (step.failed) return "failed";
  if (step.type === "llm") return "llm";
  if (step.type === "tool") return "tool";
  return "other";
}

const KIND_CLASS: Record<StripKind, string> = {
  failed: "bg-[#ff4d3d]",
  llm: "bg-[#090909]",
  tool: "bg-[#f4d44d] outline outline-1 -outline-offset-1 outline-black/30",
  other: "bg-black/15",
};
const KIND_LABEL: Record<StripKind, string> = { failed: "failed step", llm: "LLM call", tool: "tool call", other: "other step" };

/** One small block per recent step: ink for LLM calls, yellow for tools, red for the failed step, grey for the rest. */
export function SessionStepStrip({ steps }: { steps: StripStep[] }) {
  if (steps.length === 0) return null;
  const kinds = steps.map(stripKind);
  const count = (kind: StripKind) => kinds.filter((value) => value === kind).length;
  const label = `Latest ${steps.length} steps: ${count("llm")} LLM calls, ${count("tool")} tool calls, ${count("failed")} failed`;
  return (
    <div role="img" aria-label={label} title={label} data-testid="session-step-strip" className="flex h-3 items-stretch gap-px">
      {kinds.map((kind, index) => <span key={index} data-kind={kind} title={KIND_LABEL[kind]} className={`w-1.5 ${KIND_CLASS[kind]}`} />)}
    </div>
  );
}
