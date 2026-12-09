import { inngest } from "@/lib/inngest";
import { runLabelRow, type LabelSpan, type RunLabelRow } from "@/lib/run-labels";
import { getSpansForRun, insertRunLabels, projectsWithRecentRuns, unlabelledFinishedRunIds } from "@/lib/tinybird";

export const RUN_LABEL_EVENT = "uncoil/runs.label";
/** Runs labelled per project in one pass; the next pass, five minutes later, picks up the rest. */
export const LABEL_BATCH = 200;
const GUARD_PRIMITIVES = new Set(["cost_cap", "loop_stop", "kill_switch"]);

type JobSpan = LabelSpan & { metadata?: Record<string, unknown> | null; latencyMs?: number };
export type LabelDeps = {
  runIds: (limit: number) => Promise<string[]>;
  spans: (runId: string) => Promise<JobSpan[]>;
  save: (rows: RunLabelRow[]) => Promise<void>;
};

/**
 * Same rule as the stored run summary: a run with errors finished if its last closing step is run_end
 * (a retry saved it), and failed otherwise. The Spend Guard stop comes from its `guard_stop` step.
 */
export function runSummaryFromSpans(spans: JobSpan[]) {
  const end = (s: JobSpan) => (Date.parse(s.createdAt ?? "") || 0) + (s.latencyMs ?? 0);
  const errors = spans.filter((s) => s.spanType === "error" || Boolean(s.errorType) || Boolean(s.timedOut)).length;
  const closing = spans.filter((s) => s.spanType === "run_end" || s.spanType === "error").sort((a, b) => end(b) - end(a))[0];
  const primitive = spans.find((s) => s.toolName === "guard_stop")?.metadata?.primitive;
  return {
    status: errors && closing?.spanType !== "run_end" ? "failed" : "completed",
    guardStop: typeof primitive === "string" && GUARD_PRIMITIVES.has(primitive) ? primitive : undefined,
  };
}

/** Labels one batch of a project's finished, unlabelled runs and saves them in one insert. */
export async function labelProjectRuns(projectId: string, deps: LabelDeps) {
  const runIds = await deps.runIds(LABEL_BATCH);
  const rows: RunLabelRow[] = [];
  for (const runId of runIds) {
    const spans = await deps.spans(runId);
    if (spans.length) rows.push(runLabelRow(projectId, runId, spans, runSummaryFromSpans(spans)));
  }
  await deps.save(rows);
  return { labelled: rows.length };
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
    const projects = await step.run("list-projects", projectsWithRecentRuns);
    if (projects.length) await step.sendEvent("queue-labels", projects.map((projectId) => ({ name: RUN_LABEL_EVENT, data: { projectId } })));
    return { queued: projects.length };
  },
);
