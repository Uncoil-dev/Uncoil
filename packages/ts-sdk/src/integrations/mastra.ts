import { currentGuard, currentTraceContext } from "../index";
import { GuardStopError, type GuardStep, type SpendGuard } from "../guard";
import {
  observation,
  type Observation,
  type IntegrationOptions,
} from "./observation";

/** The parts of a Mastra exported span this exporter reads. */
type MastraSpan = {
  id: string;
  traceId: string;
  name: string;
  type: string;
  parentSpanId?: string;
  isRootSpan?: boolean;
  model?: string;
  attributes?: {
    model?: string;
    finishReason?: string;
    usage?: {
      inputTokens?: number;
      outputTokens?: number;
      inputDetails?: { cacheRead?: number; cacheWrite?: number };
    };
  };
  input?: unknown;
  output?: unknown;
  errorInfo?: { message: string; id?: string; name?: string };
};
type MastraUsage = NonNullable<NonNullable<MastraSpan["attributes"]>["usage"]>;
const usageFields = (usage: MastraUsage) => ({
  ...usage,
  input_tokens: usage.inputTokens,
  output_tokens: usage.outputTokens,
  cache_read_input_tokens: usage.inputDetails?.cacheRead,
  cache_creation_input_tokens: usage.inputDetails?.cacheWrite,
});
/** Mastra types a span's attributes per span type, which no single shape here matches, so the span is left open. */
type MastraTracingEvent = { type: string; exportedSpan: any };

/** Mastra span types that become Uncoil steps. Chunk, inference, processor and other internal spans are folded into their parent. */
const SPAN_TYPES: Record<string, string> = {
  agent_run: "agent",
  workflow_run: "agent",
  workflow_step: "span",
  model_generation: "llm_call",
  tool_call: "tool_call",
  mcp_tool_call: "tool_call",
  client_tool_call: "tool_call",
  provider_tool_call: "tool_call",
  rag_vector_operation: "retrieval",
};

/** A model call or tool call the Spend Guard counted when it started. */
type Guarded = { guard: SpendGuard; step: GuardStep; reserved: number };

const toolStep = (name: string, input: unknown): GuardStep => ({ name, type: "tool", input });

/**
 * Lets the Spend Guard of the `traceAgent` run stop a Mastra agent. Mastra ignores errors from exporters, so it needs
 * this next to `UncoilMastraExporter`. Set it once on the agent, or spread it into the options of one call:
 *
 *   new Agent({ ..., defaultOptions: mastraGuard })
 *   agent.generate(question, { ...mastraGuard(), maxSteps: 20 })
 *
 * It returns an `abortSignal`, which stops the next model call, and a `beforeToolCall` hook, which skips the next tool.
 * Passing your own `abortSignal` or `hooks` to a call replaces these. Without a guarded run it returns no options.
 */
export function mastraGuard() {
  const guard = currentGuard();
  if (!guard) return {};
  return {
    abortSignal: guard.signal,
    hooks: {
      beforeToolCall: ({ toolName, input }: { toolName: string; input: unknown }) => {
        try { guard.check(toolStep(toolName, input)); } catch (stop) {
          if (stop instanceof GuardStopError) return { proceed: false as const, output: stop.message };
        }
      },
    },
  };
}

/**
 * Structural Mastra observability exporter (`ObservabilityExporter`); no mandatory framework dependency.
 * Add an instance to an observability config's `exporters` list.
 */
export class UncoilMastraExporter {
  name = "uncoil";
  private runs = new Map<string, Observation>();
  /** Maps every seen span id to the nearest exported ancestor (itself when exported). */
  private anchors = new Map<string, string | undefined>();
  private guards = new Map<string, SpendGuard | undefined>();
  private guarded = new Map<string, Guarded>();
  /** Model generations whose model calls Mastra reports one by one, so their total is not counted again. */
  private stepped = new Set<string>();
  constructor(private options: IntegrationOptions = {}) {}

  async exportTracingEvent(event: MastraTracingEvent): Promise<void> {
    try {
      if (event.type === "span_started") this.start(event.exportedSpan);
      else if (event.type === "span_ended") this.end(event.exportedSpan);
    } catch {
      /* Telemetry cannot change application behavior. */
    }
  }

  private start(span: MastraSpan) {
    const type = SPAN_TYPES[span.type];
    const parent = span.parentSpanId ? this.anchors.get(span.parentSpanId) : undefined;
    this.startGuarded(span, parent);
    if (!type) {
      this.anchors.set(span.id, parent);
      return;
    }
    if (this.runs.has(span.id)) return;
    const ancestor = parent ? this.runs.get(parent) : undefined;
    const context = currentTraceContext();
    const outer = !ancestor && context?.runId && context.runId !== "unknown" ? context : undefined;
    this.anchors.set(span.id, span.id);
    this.runs.set(
      span.id,
      observation("mastra", span.model ?? span.attributes?.model ?? "", span.input, this.options, {
        runId: ancestor?.runId ?? outer?.runId ?? span.traceId,
        parentSpanId: ancestor?.id ?? outer?.spanId,
        spanId: span.id,
        root: !ancestor && !outer,
        type,
        name: span.name,
        ownGuard: true,
      }),
    );
  }

  /**
   * One generation span covers every model call of an agent run, so the guard counts the `model_step` spans inside it.
   * A stop cannot be thrown to Mastra from here. It aborts the guard's signal, which `mastraGuard` hands to the agent.
   */
  private startGuarded(span: MastraSpan, parent?: string) {
    const guard = (parent && this.guards.get(parent)) || currentGuard();
    if (SPAN_TYPES[span.type]) this.guards.set(span.id, guard);
    const isTool = SPAN_TYPES[span.type] === "tool_call";
    if (!guard || (!isTool && span.type !== "model_step")) return;
    if (!isTool && parent) this.stepped.add(parent);
    // Mastra names the span "tool: 'search'"; the guard uses the tool's own name, like the hook in mastraGuard.
    const step = isTool ? toolStep(/'(.+)'$/.exec(span.name)?.[1] ?? span.name, span.input) : { name: "mastra", type: "llm", input: `turn ${span.id}` };
    let reserved = 0;
    try { reserved = guard.beforeStep(step); } catch { /* Recorded by the guard; its signal is aborted now. */ }
    this.guarded.set(span.id, { guard, step, reserved });
  }

  private endGuarded(span: MastraSpan, parent?: string) {
    const entry = this.guarded.get(span.id);
    this.guarded.delete(span.id);
    const guard = entry?.guard ?? this.guards.get(span.id);
    this.guards.delete(span.id);
    const counted = this.stepped.delete(span.id);
    if (!guard) return;
    const error = span.errorInfo ? new Error(span.errorInfo.message) : undefined;
    if (entry?.step.type === "tool") return guard.afterStep(entry.step, { output: span.output, error });
    if (entry || (span.type === "model_generation" && !counted)) {
      const step = entry?.step ?? { name: "mastra", type: "llm", input: `turn ${span.id}` };
      const result = { ...this.priced(span, parent), output: span.output, error };
      if (entry) guard.afterStep(step, result, entry.reserved);
      else guard.record(step, result);
    }
    // Finished although the guard had stopped the run: Mastra never got the signal, or the last model call was already
    // done. Its answer is real. An agent called by a tool of the stopped agent says nothing about the outer run.
    const reason = span.attributes?.finishReason;
    if (span.type === "model_generation" && guard.stopped && !error && reason && !this.insideTool(parent)) {
      if (reason === "aborted") guard.noteObeyed();
      else guard.noteOutran("llm", "Set defaultOptions: mastraGuard on the Mastra agent, or spread mastraGuard() into the options of the call, so the run can be stopped.");
    }
  }

  private priced(span: MastraSpan, parent?: string) {
    const usage = span.attributes?.usage;
    if (!usage) return {};
    // Never finished, so nothing is sent: it only works out the tokens and the cost.
    const model = span.attributes?.model ?? span.model ?? (parent && this.runs.get(parent)?.data.modelId) ?? "";
    const call = observation("mastra", model, undefined, this.options, { runId: span.traceId, ownGuard: true, unsent: true });
    call.usage(usageFields(usage), model);
    return { costUsd: call.data.costUsd, inputTokens: call.data.inputTokens, outputTokens: call.data.outputTokens };
  }

  private insideTool(id?: string): boolean {
    for (let run = id ? this.runs.get(id) : undefined; run; run = run.data.parentSpanId ? this.runs.get(run.data.parentSpanId) : undefined) {
      if (run.data.spanType === "tool_call") return true;
    }
    return false;
  }

  private end(span: MastraSpan) {
    const run = this.runs.get(span.id);
    this.anchors.delete(span.id);
    this.endGuarded(span, span.parentSpanId ? this.anchors.get(span.parentSpanId) : undefined);
    if (!run) return;
    this.runs.delete(span.id);
    const usage = span.attributes?.usage;
    if (usage && SPAN_TYPES[span.type] === "llm_call")
      run.usage(usageFields(usage));
    const info = span.errorInfo;
    run.finish(
      span.output,
      info ? { name: info.name ?? info.id, message: info.message } : undefined,
    );
  }

  async flush(): Promise<void> {}

  async shutdown(): Promise<void> {
    this.runs.clear();
    this.anchors.clear();
    this.guards.clear();
    this.guarded.clear();
    this.stepped.clear();
  }
}
