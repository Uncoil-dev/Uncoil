export interface RetrySpan {
  spanId: string;
  parentSpanId: string;
  spanType: string;
  createdAt: string;
  name: string;
  input?: string;
  errorType?: string;
}

export interface RetryInfo {
  /** The failed step this one repeats. */
  ofSpanId: string;
  /** 1-based position of that failed step in the run's start order. */
  ofStep: number;
  /** 2 for the first repeat of a failed call, 3 for the next, and so on. */
  attempt: number;
}

const failed = (span: RetrySpan) => span.spanType === "error" || Boolean(span.errorType);
const compact = (value?: string) => (value ?? "").replace(/\s+/g, "");

/**
 * Marks a step as a retry when an earlier failed sibling made the same call: same parent, type, name
 * and input. A repeat after a success is not a retry, and neither is the same call with different input.
 */
export function detectRetries(spans: RetrySpan[]): Map<string, RetryInfo> {
  const ordered = spans
    .map((span, index) => ({ span, index, time: Date.parse(span.createdAt) }))
    .sort((a, b) => (a.time - b.time) || (a.index - b.index));
  const result = new Map<string, RetryInfo>();
  ordered.forEach(({ span, time }, position) => {
    for (let back = position - 1; back >= 0; back--) {
      const earlier = ordered[back];
      const prior = earlier.span;
      if (prior.parentSpanId !== span.parentSpanId || prior.spanType !== span.spanType || prior.name !== span.name) continue;
      // Only the nearest earlier attempt of this call counts; a success ends the chain.
      if (compact(prior.input) !== compact(span.input) || earlier.time > time) continue;
      if (failed(prior)) {
        const attempt = (result.get(prior.spanId)?.attempt ?? 1) + 1;
        result.set(span.spanId, { ofSpanId: prior.spanId, ofStep: back + 1, attempt });
      }
      return;
    }
  });
  return result;
}
