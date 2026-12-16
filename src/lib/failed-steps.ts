type Step = {
  spanId: string;
  parentSpanId?: string;
  spanType: string;
  errorType?: string;
  errorMessage?: string;
};

function isFailed(span: Step) {
  return Boolean(span.errorMessage) || span.spanType === "error" || Boolean(span.errorType);
}

/** A failed child also marks its parent failed. Count the originating steps once, like ERROR_COUNT_EXPR. */
export function failedStepIds(spans: Step[]): Set<string> {
  const failed = spans.filter(isFailed);
  const parents = new Set(failed.map((span) => span.parentSpanId).filter(Boolean));
  const ids = new Set(failed.filter((span) => !parents.has(span.spanId)).map((span) => span.spanId));
  // A malformed cycle must not hide every failure.
  if (!ids.size && failed.length) ids.add(failed[0].spanId);
  return ids;
}
