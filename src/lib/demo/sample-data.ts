import { demoRuns, demoSpans, type DemoRun, type DemoSpan } from "./demo-project";
import { DEMO_RETRY_RUN_ID } from "./retry-run";

import { DEMO_VOICE_RUN_ID } from "./voice-call";
import { SAMPLE_ENVIRONMENT, SAMPLE_RUN_PREFIX, SAMPLE_TAG } from "./sample-markers";

export { SAMPLE_ENVIRONMENT, SAMPLE_RUN_PREFIX, SAMPLE_TAG };
const SAMPLE_RUN_COUNT = 24;
const RECENT_WINDOW_MS = 36 * 3_600_000;

/** A mix of the cases people want to see: failed runs, retried runs, cost spikes, then ordinary healthy runs. */
export function pickSampleRuns(runs: DemoRun[], nowMs: number, count = SAMPLE_RUN_COUNT): DemoRun[] {
  const linked = [DEMO_RETRY_RUN_ID, DEMO_VOICE_RUN_ID];
  const recent = runs.filter((run) => run.startMs >= nowMs - RECENT_WINDOW_MS && !linked.includes(run.runId)).sort((a, b) => b.startMs - a.startMs);
  const chosen = new Set<DemoRun>();
  const take = (candidates: DemoRun[], limit: number) => {
    for (const run of candidates) { if (limit <= 0 || chosen.size >= count) return; if (!chosen.has(run)) { chosen.add(run); limit -= 1; } }
  };
  take(recent.filter((run) => run.errorCount > 0), 6);
  take(recent.filter((run) => run.retries > 0), 4);
  take([...recent].sort((a, b) => b.totalCostUsd - a.totalCostUsd), 3);
  take(recent, count);
  return [...chosen].sort((a, b) => a.startMs - b.startMs);
}

/** Steps of the sample runs, relabelled for one project so the demo project's own ids never leak into it. */
export function buildSampleSpans(projectId: string, nowMs = Date.now()) {
  const out: Array<Omit<DemoSpan, "metadata"> & { metadata: Record<string, unknown> }> = [];
  for (const run of pickSampleRuns(demoRuns(nowMs), nowMs)) {
    const found = demoSpans(run.runId, nowMs);
    if (!found) continue;
    for (const { metadata, ...span } of found.spans) {
      out.push({
        ...span,
        metadata: { ...(JSON.parse(metadata || "{}") as Record<string, unknown>), sample: true },
        projectId,
        runId: `${SAMPLE_RUN_PREFIX}${span.runId}`,
        spanId: `${SAMPLE_RUN_PREFIX}${span.spanId}`,
        parentSpanId: span.parentSpanId ? `${SAMPLE_RUN_PREFIX}${span.parentSpanId}` : "",
        sessionId: span.sessionId ? `${SAMPLE_RUN_PREFIX}${span.sessionId}` : "",
        environment: SAMPLE_ENVIRONMENT,
        tags: [...span.tags, SAMPLE_TAG],
      });
    }
  }
  return out;
}
