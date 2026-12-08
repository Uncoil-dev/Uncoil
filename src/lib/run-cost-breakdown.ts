import { contextGrowth } from "./trace-context-growth";

export interface CostSpan {
  spanId: string;
  parentSpanId?: string;
  spanType: string;
  name: string;
  createdAt: string;
  input?: string;
  costUsd?: number | null;
  inputTokens?: number | null;
}

export interface StepCost {
  spanId: string;
  name: string;
  costUsd: number;
  /** Share of the run total, 0 to 1; 0 when the run has no cost. */
  share: number;
  /** True when an earlier span made the identical call (same parent, type, name and input). */
  repeated: boolean;
}

export interface RunCostBreakdown {
  totalUsd: number;
  steps: StepCost[];
  /** Cost of repeated identical calls, the first call of each kind is not counted. */
  wastedUsd: number;
  wastedShare: number;
  mostExpensive: StepCost | null;
  /** Input tokens per model call in start order, with growth against the first call. */
  contextGrowth: ReturnType<typeof contextGrowth>;
}

const cost = (span: CostSpan) => (Number.isFinite(span.costUsd) && (span.costUsd as number) > 0 ? (span.costUsd as number) : 0);
const compact = (value?: string) => (value ?? "").replace(/\s+/g, "");

/**
 * Splits a run's cost across its steps. A span whose descendants carry cost is an aggregate of them,
 * so only the leaf-most costed spans count and nothing is added twice. Missing or invalid costs count as zero.
 */
export function runCostBreakdown(spans: CostSpan[]): RunCostBreakdown {
  const parentOf = new Map(spans.map((span) => [span.spanId, span.parentSpanId]));
  const hasCostedDescendant = new Set<string>();
  for (const span of spans) {
    if (!cost(span)) continue;
    const seen = new Set([span.spanId]);
    for (let parent = parentOf.get(span.spanId); parent && !seen.has(parent); parent = parentOf.get(parent)) {
      seen.add(parent);
      hasCostedDescendant.add(parent);
    }
  }
  const ordered = spans
    .map((span, index) => ({ span, index, time: Date.parse(span.createdAt) }))
    .sort((a, b) => (Number.isFinite(a.time) && Number.isFinite(b.time) && a.time !== b.time ? a.time - b.time : a.index - b.index));
  const calls = new Set<string>();
  const counted = ordered
    .filter(({ span }) => cost(span) > 0 && !hasCostedDescendant.has(span.spanId))
    .map(({ span }) => {
      const key = JSON.stringify([span.parentSpanId ?? "", span.spanType, span.name, compact(span.input)]);
      const repeated = calls.has(key);
      calls.add(key);
      return { span, repeated };
    });
  const totalUsd = counted.reduce((sum, { span }) => sum + cost(span), 0);
  const steps = counted.map(({ span, repeated }): StepCost => ({
    spanId: span.spanId, name: span.name, costUsd: cost(span), share: totalUsd > 0 ? cost(span) / totalUsd : 0, repeated,
  }));
  const wastedUsd = steps.filter((step) => step.repeated).reduce((sum, step) => sum + step.costUsd, 0);
  const mostExpensive = steps.reduce<StepCost | null>((top, step) => (!top || step.costUsd > top.costUsd ? step : top), null);
  const llm = spans.filter((span) => span.spanType === "llm").map((span) => ({ spanId: span.spanId, createdAt: span.createdAt, inputTokens: span.inputTokens ?? undefined }));
  return { totalUsd, steps, wastedUsd, wastedShare: totalUsd > 0 ? wastedUsd / totalUsd : 0, mostExpensive, contextGrowth: contextGrowth(llm) };
}
