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

export interface GrowthBar { spanId: string; firstIndex: number; calls: number; inputTokens: number; grown: boolean }

/**
 * Bars for the context growth strip. Up to `maxBars` calls get one bar each; longer runs fold
 * neighbouring calls into one bar that shows the group's largest input and keeps its flag, so
 * the strip fits its column however many calls a run makes.
 */
export function growthBars(points: ContextPoint[], maxBars: number): GrowthBar[] {
  const size = Math.max(1, Math.ceil(points.length / Math.max(1, maxBars)));
  const bars: GrowthBar[] = [];
  for (let start = 0; start < points.length; start += size) {
    const group = points.slice(start, start + size);
    const top = group.reduce((best, point) => (point.inputTokens > best.inputTokens ? point : best));
    bars.push({ spanId: top.spanId, firstIndex: start, calls: group.length, inputTokens: top.inputTokens, grown: group.some((point) => point.grown) });
  }
  return bars;
}
