/**
 * The one error-rate definition for the Tracing and Failures pages: runs that hit at least one failed step,
 * whether the run then failed or finished through a retry, as a share of all runs in the range.
 */
export function errorRateShare(stats: { traces: number; errors: number; recovered?: number }) {
  return stats.traces ? (stats.errors + (stats.recovered ?? 0)) / stats.traces : 0;
}
