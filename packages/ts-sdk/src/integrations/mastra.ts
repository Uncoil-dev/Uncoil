import { currentTraceContext } from "../index";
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

/**
 * Structural Mastra observability exporter (`ObservabilityExporter`); no mandatory framework dependency.
 * Add an instance to an observability config's `exporters` list.
 */
export class UncoilMastraExporter {
  name = "uncoil";
  private runs = new Map<string, Observation>();
  /** Maps every seen span id to the nearest exported ancestor (itself when exported). */
  private anchors = new Map<string, string | undefined>();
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
      }),
    );
  }

  private end(span: MastraSpan) {
    const run = this.runs.get(span.id);
    this.anchors.delete(span.id);
    if (!run) return;
    this.runs.delete(span.id);
    const usage = span.attributes?.usage;
    if (usage && SPAN_TYPES[span.type] === "llm_call")
      run.usage({
        ...usage,
        input_tokens: usage.inputTokens,
        output_tokens: usage.outputTokens,
        cache_read_input_tokens: usage.inputDetails?.cacheRead,
        cache_creation_input_tokens: usage.inputDetails?.cacheWrite,
      });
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
  }
}
