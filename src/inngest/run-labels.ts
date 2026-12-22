import { inngest } from "@/lib/inngest";
import { recordJobRun } from "@/lib/job-health";
import { closesRun } from "@/lib/failed-steps";
import { timeMs } from "@/lib/failure-types";
import { runLabelRow, type LabelSpan, type RunLabelRow } from "@/lib/run-labels";
import { ensureRunLabelsTable, getSpansForRun, insertRunLabels, projectsWithRecentRuns, unlabelledFinishedRunIds } from "@/lib/tinybird";

export const RUN_LABEL_EVENT = "uncoil/runs.label";
/** Runs labelled per project in one pass; the next pass, five minutes later, picks up the rest. */
export const LABEL_BATCH = 200;
const GUARD_PRIMITIVES = new Set(["cost_cap", "loop_stop", "kill_switch"]);

type JobSpan = LabelSpan & { metadata?: string | Record<string, unknown> | null; latencyMs?: number };
/** Most batches one pass takes for a project, so a burst is worked off without one project holding the job. */
export const MAX_BATCHES = 5;

/** Span metadata is stored as a JSON string; older rows or tests may hand over the object itself. */
function metadataOf(span: JobSpan): Record<string, unknown> {
  if (span.metadata && typeof span.metadata === "object") return span.metadata;
  try {
    const parsed: unknown = JSON.parse(span.metadata || "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
export type LabelDeps = {
  runIds: (limit: number) => Promise<string[]>;
  spans: (runId: string) => Promise<JobSpan[]>;
  save: (rows: RunLabelRow[]) => Promise<void>;
};

/**
 * Same rule as the stored run summary: a run with errors finished if its last closing step is run_end
 * (a retry saved it), and failed otherwise. A run that never sent a closing step failed when its last step to end did;
 * ends within the same millisecond count as failed. The Spend Guard stop comes from its `guard_stop` step.
 */
export function runSummaryFromSpans(spans: JobSpan[]) {
  const end = (s: JobSpan) => timeMs(s.createdAt) + (s.latencyMs ?? 0);
  const failed = (s: JobSpan) => s.spanType === "error" || Boolean(s.errorType) || Boolean(s.timedOut);
  const errors = spans.filter(failed);
  const lastEnd = (list: JobSpan[]) => list.reduce((latest, s) => Math.max(latest, end(s)), 0);
  const wentOn = !spans.some(closesRun) && lastEnd(spans.filter((s) => !failed(s))) > lastEnd(errors);
  const closing = spans.filter((s) => s.spanType === "run_end" || s.spanType === "error").sort((a, b) => end(b) - end(a))[0];
  const guard = spans.find((s) => s.toolName === "guard_stop");
  const primitive = guard ? metadataOf(guard).primitive : undefined;
  return {
    status: errors.length && closing?.spanType !== "run_end" && !wentOn ? "failed" : "completed",
    guardStop: typeof primitive === "string" && GUARD_PRIMITIVES.has(primitive) ? primitive : undefined,
  };
}

/**
 * Labels a project's finished, unlabelled runs a batch at a time, saving each batch in one insert, until a
 * batch comes back short or MAX_BATCHES have run. A run with no steps left gets no row and is not asked for again.
 */
export async function labelProjectRuns(projectId: string, deps: LabelDeps) {
  let labelled = 0;
  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    const runIds = await deps.runIds(LABEL_BATCH);
    const rows: RunLabelRow[] = [];
    for (const runId of runIds) {
      const spans = await deps.spans(runId);
      if (spans.length) rows.push(runLabelRow(projectId, runId, spans, runSummaryFromSpans(spans)));
    }
    await deps.save(rows);
    labelled += rows.length;
    if (runIds.length < LABEL_BATCH || !rows.length) break;
  }
  return { labelled };
}

export const labelRuns = inngest.createFunction(
  {
    id: "label-runs", name: "Label failed runs", retries: 2,
    concurrency: { limit: 1, key: "event.data.projectId" },
    triggers: [{ event: RUN_LABEL_EVENT }],
  },
  async ({ event, step }) => {
    const projectId = String(event.data.projectId);
    return step.run("label", () => labelProjectRuns(projectId, {
      runIds: (limit) => unlabelledFinishedRunIds(projectId, limit),
      spans: (runId) => getSpansForRun(runId, projectId),
      save: insertRunLabels,
    }));
  },
);

/** Every five minutes, asks each project with recent steps to label its finished runs. */
export const labelRunsSweep = inngest.createFunction(
  { id: "label-runs-sweep", name: "Queue run labelling", retries: 1, triggers: [{ cron: "*/5 * * * *" }] },
  async ({ step }) => {
    // The label table is additive and created on first use, so no hand-run migration is needed.
    await step.run("ensure-table", ensureRunLabelsTable);
    const projects = await step.run("list-projects", projectsWithRecentRuns);
    if (projects.length) await step.sendEvent("queue-labels", projects.map((projectId) => ({ name: RUN_LABEL_EVENT, data: { projectId } })));
    await recordJobRun("label-runs-sweep");
    return { queued: projects.length };
  },
);
