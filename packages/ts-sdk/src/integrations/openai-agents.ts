import { observation, type Observation, type IntegrationOptions } from "./observation";

type Value = Record<string, any>;

/**
 * Tracing processor for the OpenAI Agents SDK for JavaScript (`@openai/agents`). Register it once:
 *
 *   import { addTraceProcessor } from "@openai/agents";
 *   addTraceProcessor(new UncoilTracingProcessor());
 *
 * Each Agents trace becomes one Uncoil run. Agent, function-tool, handoff and model-call spans become steps,
 * with token usage on model calls. The processor is structural, so the Agents SDK stays an optional dependency.
 */
export class UncoilTracingProcessor {
  private steps = new Map<string, Observation>();
  /** Spans the processor does not record (such as turns) point at their own parent so children stay attached. */
  private aliases = new Map<string, string | undefined>();
  constructor(private options: IntegrationOptions = {}) {}

  private begin(runId: string, id: string, parent: string | undefined, type: string, name: string, model: string, input?: unknown) {
    this.steps.set(id, observation("openai-agents", model, input, this.options, { runId, spanId: id, parentSpanId: parent, root: parent === undefined, type, name }));
  }

  async start() {}

  async onTraceStart(trace: Value) {
    this.begin(trace.traceId, trace.traceId, undefined, "agent", trace.name ?? "agent", "");
  }

  async onTraceEnd(trace: Value) {
    const root = this.steps.get(trace.traceId);
    this.steps.delete(trace.traceId);
    root?.finish();
  }

  async onSpanStart(span: Value) {
    const data: Value = span.spanData ?? {};
    const parent = this.aliases.has(span.parentId) ? this.aliases.get(span.parentId) : span.parentId ?? span.traceId;
    const kind = data.type;
    if (!["agent", "function", "generation", "response", "handoff"].includes(kind)) {
      this.aliases.set(span.spanId, parent);
      return;
    }
    const model = typeof data.model === "string" ? data.model : "";
    const type = kind === "agent" ? "agent" : kind === "function" || kind === "handoff" ? "tool_call" : "llm_call";
    const name = kind === "handoff" ? `handoff: ${data.from_agent} -> ${data.to_agent}` : type === "llm_call" ? model || kind : data.name ?? kind;
    this.begin(span.traceId, span.spanId, parent, type, name, model, data.input ?? data._input);
  }

  async onSpanEnd(span: Value) {
    this.aliases.delete(span.spanId);
    const step = this.steps.get(span.spanId);
    if (!step) return;
    this.steps.delete(span.spanId);
    const data: Value = span.spanData ?? {};
    const response: Value | undefined = data._response;
    const usage = data.usage ?? response?.usage;
    if (usage) step.usage(usage, response?.model ?? data.model);
    else if (response?.model) step.data.modelId = response.model;
    if (data.type === "agent") {
      const extra = Object.fromEntries(["handoffs", "tools", "output_type"].filter((key) => data[key]?.length).map((key) => [key, data[key]]));
      step.data.metadata = { ...step.data.metadata, ...extra };
    }
    const failure = span.error;
    step.finish(data.output ?? response?.output, failure ? new Error(failure.message ?? "Agent step failed") : undefined);
  }

  async shutdown() {
    this.steps.clear();
    this.aliases.clear();
  }

  async forceFlush() {}
}
