type StepLike = { spanId: string; spanType: string; toolName?: string; createdAt: string; errorType?: string };

const failed = (span: StepLike) => span.spanType === "error" || Boolean(span.errorType);

/**
 * Failed tool steps the agent got past: the same tool worked later in the run, and the run did not end in an error.
 * These are normal for coding agents (a wrong path, then the right one), so they show as recovered, not as the problem.
 */
export function recoveredFailures(spans: StepLike[]): Set<string> {
  const ordered = [...spans].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const recovered = new Set<string>();
  ordered.forEach((span, index) => {
    if (!failed(span) || !span.toolName) return;
    const later = ordered.slice(index + 1);
    if (later.some((next) => next.spanType === "error")) return;
    if (later.some((next) => next.toolName === span.toolName && !failed(next))) recovered.add(span.spanId);
  });
  return recovered;
}
