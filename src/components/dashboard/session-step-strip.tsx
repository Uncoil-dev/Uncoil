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
  failed: "grid place-items-center bg-[#090909] font-mono text-[8px] leading-none text-[#eceae3]",
  llm: "bg-[#090909]/60",
  tool: "bg-[#f4d44d] outline outline-1 -outline-offset-1 outline-black/30",
  other: "bg-black/15",
};
const KIND_LABEL: Record<StripKind, string> = { failed: "failed step", llm: "LLM call", tool: "tool call", other: "other step" };

/** One small block per recent step: ink for LLM calls, yellow for tools, a black block with a cream x for the failed step, grey for the rest. */
export function SessionStepStrip({ steps }: { steps: StripStep[] }) {
  if (steps.length === 0) return null;
  const kinds = steps.map(stripKind);
  const count = (kind: StripKind) => kinds.filter((value) => value === kind).length;
  const label = `Latest ${steps.length} steps: ${count("llm")} LLM calls, ${count("tool")} tool calls, ${count("failed")} failed`;
  return (
    <div role="img" aria-label={label} title={label} data-testid="session-step-strip" className="flex h-3 items-stretch gap-px">
      {kinds.map((kind, index) => <span key={index} data-kind={kind} title={KIND_LABEL[kind]} className={`w-2 ${KIND_CLASS[kind]}`}>{kind === "failed" ? "×" : null}</span>)}
    </div>
  );
}
