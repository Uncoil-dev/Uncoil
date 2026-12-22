import { observation, type Observation, type IntegrationOptions } from "./observation";

type Value = Record<string, any>;

/** The SDK keeps a generic message ("Error running tool") and puts the real cause under data.error; show both. */
function failureText(failure: Value): string {
  const message = String(failure.message ?? "Agent step failed");
  const cause = failure.data?.error;
  // With sensitive data turned off the SDK sends the bare word "Error" as the cause, which says nothing.
  if (typeof cause !== "string" || !cause || cause === "Error" || message.includes(cause)) return message;
  return `${message}: ${cause}`;
}

/**
 * Tracing processor for the OpenAI Agents SDK for JavaScript (`@openai/agents`). Register it once:
 *
 *   import { addTraceProcessor } from "@openai/agents";
 *   addTraceProcessor(new UncoilTracingProcessor());
 *
 * Each Agents trace becomes one Uncoil run. Agent, function-tool, handoff and model-call spans become steps,
 * with token usage on model calls. The trace's groupId becomes the session, and `end_user_id` or `user_id` in its
 * metadata becomes the user. The processor is structural, so the Agents SDK stays an optional dependency.
 */
export class UncoilTracingProcessor {
  private steps = new Map<string, Observation>();
  /** Spans the processor does not record (such as turns) point at their own parent so children stay attached. */
  private aliases = new Map<string, string | undefined>();
  /** Per trace: the session and user every step of that run carries. */
  private identity = new Map<string, { sessionId?: string; endUserId?: string }>();
  /** Per trace: how the agent run that ended last failed, if it did. */
  private failures = new Map<string, Error | undefined>();
  constructor(private options: IntegrationOptions = {}) {}

  private begin(runId: string, id: string, parent: string | undefined, type: string, name: string, model: string, input?: unknown) {
    const step = observation("openai-agents", model, input, this.options, { runId, spanId: id, parentSpanId: parent, root: parent === undefined, type, name });
    Object.assign(step.data, this.identity.get(runId));
    this.steps.set(id, step);
  }

  async start() {}

  async onTraceStart(trace: Value) {
    const meta: Value = trace.metadata ?? {};
    const user = meta.end_user_id ?? meta.user_id ?? meta.endUserId ?? meta.userId;
    this.identity.set(trace.traceId, {
      ...(trace.groupId ? { sessionId: String(trace.groupId) } : {}),
      ...(user ? { endUserId: String(user) } : {}),
    });
    this.begin(trace.traceId, trace.traceId, undefined, "agent", trace.name ?? "agent", "");
  }

  async onTraceEnd(trace: Value) {
    const root = this.steps.get(trace.traceId);
    const failure = this.failures.get(trace.traceId);
    this.steps.delete(trace.traceId);
    this.identity.delete(trace.traceId);
    this.failures.delete(trace.traceId);
    root?.finish(undefined, failure);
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
    const failure = span.error ? new Error(failureText(span.error)) : undefined;
    // A trace has no error of its own. Its last agent run to end decides whether it failed, so a retry that works still counts as a success.
    if (["task", "agent"].includes(span.spanData?.type) && this.steps.has(span.traceId)) this.failures.set(span.traceId, failure);
    const step = this.steps.get(span.spanId);
    if (!step) return;
    this.steps.delete(span.spanId);
    const data: Value = span.spanData ?? {};
    // The SDK fills in tool arguments, prompts and the handoff target after the span starts, so read them when it ends.
    const input = data.input ?? data._input;
    if (this.options.captureInput !== false && input?.length) step.data.input = input;
    if (data.type === "handoff" && data.to_agent) step.data.toolName = `handoff: ${data.from_agent} -> ${data.to_agent}`;
    // Chat Completions models put the raw completion, with its usage, in the span output.
    const response: Value | undefined = data._response ?? (data.type === "generation" ? data.output?.[0] : undefined);
    const usage = data.usage ?? response?.usage;
    if (usage) step.usage(usage, response?.model ?? data.model);
    else if (response?.model) step.data.modelId = response.model;
    if (data.type === "agent") {
      const extra = Object.fromEntries(["handoffs", "tools", "output_type"].filter((key) => data[key]?.length).map((key) => [key, data[key]]));
      step.data.metadata = { ...step.data.metadata, ...extra };
    }
    step.finish(data.output ?? response?.output, failure);
  }

  async shutdown() {
    this.steps.clear();
    this.aliases.clear();
    this.identity.clear();
    this.failures.clear();
  }

  async forceFlush() {}
}
