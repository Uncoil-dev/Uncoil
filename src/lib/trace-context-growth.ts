export interface ContextStep { spanId: string; createdAt: string; inputTokens?: number }
export interface ContextPoint { spanId: string; index: number; inputTokens: number; ratio: number; grown: boolean }

/** A step is flagged once its input exceeds this multiple of the first call's input. */
export const CONTEXT_GROWTH_FACTOR = 2;

/**
 * Input tokens per model call in execution order, flagging calls whose input is
 * more than twice the first call's. Steps without a positive input count are skipped;
 * fewer than two usable calls give no series.
 */
export function contextGrowth(steps: ContextStep[]): ContextPoint[] {
  const calls = steps
    .map((step, order) => ({ step, order, tokens: Number(step.inputTokens), at: Date.parse(step.createdAt) }))
    .filter((call) => Number.isFinite(call.tokens) && call.tokens > 0)
    .sort((a, b) => (Number.isFinite(a.at) && Number.isFinite(b.at) && a.at !== b.at ? a.at - b.at : a.order - b.order));
  if (calls.length < 2) return [];
  const first = calls[0].tokens;
  return calls.map((call, index) => ({
    spanId: call.step.spanId, index, inputTokens: call.tokens, ratio: call.tokens / first, grown: call.tokens > first * CONTEXT_GROWTH_FACTOR,
  }));
}
