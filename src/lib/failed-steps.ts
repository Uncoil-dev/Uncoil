import { isFailed } from "./trace-diff.ts";

type Step = {
  spanId: string;
  parentSpanId?: string;
  spanType: string;
  errorType?: string;
};

/**
 * A step that ends its run: run_end, or an error step. OpenTelemetry stores any failed step as an error step, so one
 * inside a run (it has a parent and OpenTelemetry's 16-digit hex id) does not end it. CLOSES_RUN in trace-list-sql.ts matches.
 */
export function closesRun(span: Step) {
  return span.spanType === "run_end" || (span.spanType === "error" && !(span.parentSpanId && /^[0-9a-f]{16}$/i.test(span.spanId)));
}

/** A failed child also marks its parent failed. Count the originating steps once, like ERROR_COUNT_EXPR. */
export function failedStepIds<T extends Step>(spans: T[], failedWhen: (span: T) => boolean = isFailed): Set<string> {
  const failed = spans.filter(failedWhen);
  const parents = new Set(failed.map((span) => span.parentSpanId).filter(Boolean));
  const ids = new Set(failed.filter((span) => !parents.has(span.spanId)).map((span) => span.spanId));
  // A malformed cycle must not hide every failure.
  if (!ids.size && failed.length) ids.add(failed[0].spanId);
  return ids;
}
