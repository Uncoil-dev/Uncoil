/**
 * The one error-rate definition for the Tracing and Failures pages: runs that ended failed, as a share of all
 * runs in the range. A run that hit a failed step and then finished through a retry is recovered, not failed,
 * so it is shown beside the rate and never counted in it.
 */
export function errorRateShare(stats: { traces: number; errors: number }) {
  return stats.traces ? stats.errors / stats.traces : 0;
}
