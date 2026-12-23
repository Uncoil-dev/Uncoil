import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getConvexClient } from "@/lib/convex";
import { inngest } from "@/lib/inngest";
import { recordJobRun } from "@/lib/job-health";
import { closesRun } from "@/lib/failed-steps";
import { timeMs } from "@/lib/failure-types";
import { runLabelRow, type LabelSpan, type RunLabelRow } from "@/lib/run-labels";
import { getStrings, claimOnce, setStrings } from "@/lib/redis-cache";
import { aiRunLabels, checkTinybirdHealth, ensureRunLabelsTable, getSpansForRun, insertRunLabels, projectStepCounts, runsToLabel, type AiLabel, type RunToLabel } from "@/lib/tinybird";

export const RUN_LABEL_EVENT = "uncoil/runs.label";
/** Runs labelled and saved together. */
export const LABEL_BATCH = 200;
const GUARD_PRIMITIVES = new Set(["cost_cap", "loop_stop", "kill_switch"]);

type JobSpan = LabelSpan & { metadata?: string | Record<string, unknown> | null; latencyMs?: number };
/** Most batches one pass takes for a project, so one project cannot hold the job; the next pass picks up the rest. */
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
  runs: (limit: number) => Promise<RunToLabel[]>;
  spans: (runId: string) => Promise<JobSpan[]>;
  save: (rows: RunLabelRow[]) => Promise<void>;
  /** Tells the alert rules which runs gave an answer that looks wrong. */
  flag?: (runIds: string[]) => Promise<unknown>;
  /** What an AI check said about these runs, for the ones it found wrong. */
  aiLabels?: (runIds: string[]) => Promise<AiLabel[]>;
  /** Throws when storage is down, which is no fault of any one run. */
  check: () => Promise<void>;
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
 * The label of a run whose steps can't be read, sorted or saved: failed or not, as the list query counted it. Saving it
 * keeps the run in the figures and stops it from being tried on every pass; new steps make it try again.
 */
function plainLabelRow(projectId: string, run: RunToLabel): RunLabelRow {
  return {
    ...runLabelRow(projectId, run.runId, [], { status: run.failed ? "failed" : "completed" }, run.steps),
    createdAt: run.startedAt, failureType: run.failed ? "other_error" : "", evidence: run.failed ? "The steps of this run could not be sorted." : "",
  };
}

async function labelRow(projectId: string, run: RunToLabel, deps: LabelDeps) {
  const read = async () => {
    const spans = await deps.spans(run.runId);
    // The count is the one from the list: a step stored since then makes the run wait again.
    return spans.length ? runLabelRow(projectId, run.runId, spans, runSummaryFromSpans(spans), run.steps) : null;
  };
  try {
    return await read();
  } catch {
    await deps.check();
    // Once more, in case only that one read went wrong.
    return read().catch((error) => {
      console.error("A run could not be sorted:", run.runId, error);
      return plainLabelRow(projectId, run);
    });
  }
}

/** Rules find nothing in a run an AI check called wrong, so its label is carried over when the run is labelled again. Read right before the save, to see one written meanwhile. */
async function keepAiLabels(batch: { row: RunLabelRow }[], deps: LabelDeps) {
  const fine = batch.filter(({ row }) => !row.failureType && row.status !== "failed");
  if (!fine.length || !deps.aiLabels) return;
  const labels = new Map((await deps.aiLabels(fine.map(({ row }) => row.runId))).map((label) => [label.runId, label]));
  for (const { row } of fine) {
    const label = labels.get(row.runId);
    if (label) Object.assign(row, { failureType: "possible_wrong_answer", failureSource: "ai_check", evidence: label.evidence, evidenceSpanId: label.evidenceSpanId });
  }
}

/** Failure types of a run that finished without an error but whose answer looks wrong. */
const WRONG_ANSWER = new Set(["possible_wrong_answer", "claimed_without_doing"]);
/** Runs reported in one call, so the write stays small. */
const FLAG_BATCH = 25;
/** A report that hangs is given up after this long, so it cannot hold back the labels. */
const FLAG_TIMEOUT_MS = 10_000;

/** Reported before the labels are saved: if that save fails, the runs are labelled again, and a second report changes nothing. */
async function flagRows(rows: RunLabelRow[], flag: LabelDeps["flag"]) {
  const runIds = rows.filter((row) => WRONG_ANSWER.has(row.failureType)).map((row) => row.runId);
  for (let start = 0; flag && start < runIds.length; start += FLAG_BATCH) {
    const some = runIds.slice(start, start + FLAG_BATCH);
    // The labels matter more than the alert, so a report that fails twice does not stop them.
    const report = () => {
      let timer: ReturnType<typeof setTimeout>;
      const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("No answer in time")), FLAG_TIMEOUT_MS); });
      return Promise.race([flag(some), late]).finally(() => clearTimeout(timer));
    };
    await report().catch(report).catch((error) => console.error("Flagged runs could not be reported to alerts:", error));
  }
}

/** Saves a batch in one insert. If that is refused while storage works, saves run by run so one bad row costs only itself. */
async function saveRows(projectId: string, batch: { run: RunToLabel; row: RunLabelRow }[], deps: LabelDeps) {
  try {
    await deps.save(batch.map(({ row }) => row));
  } catch {
    await deps.check();
    for (const { run, row } of batch) {
      // A plain row that is refused too means the table is the problem, so that error stops the pass.
      await deps.save([row]).catch((error) => {
        console.error("A run label could not be saved:", run.runId, error);
        return deps.save([plainLabelRow(projectId, run)]);
      });
    }
  }
}

/**
 * Labels a project's waiting runs, newest first, saving a batch at a time so a failure keeps the batches before it.
 * `settled` is true when nothing is left waiting, not even a run that is still going.
 */
export async function labelProjectRuns(projectId: string, deps: LabelDeps) {
  const limit = LABEL_BATCH * MAX_BATCHES;
  const waiting = await deps.runs(limit);
  const ready = waiting.filter((run) => run.ready);
  let labelled = 0;
  for (let start = 0; start < ready.length; start += LABEL_BATCH) {
    const batch: { run: RunToLabel; row: RunLabelRow }[] = [];
    for (const run of ready.slice(start, start + LABEL_BATCH)) {
      const row = await labelRow(projectId, run, deps);
      if (row) batch.push({ run, row });
    }
    await keepAiLabels(batch, deps);
    await flagRows(batch.map(({ row }) => row), deps.flag);
    await saveRows(projectId, batch, deps);
    labelled += batch.length;
  }
  return { labelled, settled: ready.length === waiting.length && waiting.length < limit };
}

/** The project's step count when nothing was left to label. While it stands, the sweep skips the project. */
const settledKey = (projectId: string) => `labels:settled:${projectId}`;
const SETTLED_TTL_SECONDS = 24 * 60 * 60;

export const labelRuns = inngest.createFunction(
  {
    id: "label-runs", name: "Label failed runs", retries: 2,
    concurrency: { limit: 1, key: "event.data.projectId" },
    triggers: [{ event: RUN_LABEL_EVENT }],
  },
  async ({ event, step }) => {
    const projectId = String(event.data.projectId);
    return step.run("label", async () => {
      const result = await labelProjectRuns(projectId, {
        runs: (limit) => runsToLabel(projectId, limit),
        spans: (runId) => getSpansForRun(runId, projectId),
        save: insertRunLabels,
        aiLabels: (runIds) => aiRunLabels(projectId, runIds),
        flag: async (runIds) => getConvexClient().mutation(api.agentRuns.markFlagged, { serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "", projectId: projectId as Id<"projects">, runIds }),
        check: checkTinybirdHealth,
      });
      if (result.settled && event.data.steps !== undefined) await setStrings([[settledKey(projectId), String(event.data.steps)]], SETTLED_TTL_SECONDS);
      return result;
    });
  },
);

/** Projects whose stored steps changed since nothing was left to label. Without Redis that is every project. */
export async function projectsToLabel() {
  const projects = await projectStepCounts();
  const settled = await getStrings(projects.map(({ projectId }) => settledKey(projectId)));
  return projects.filter(({ steps }, i) => settled[i] !== String(steps));
}

/**
 * Labels a project's runs now rather than at the next sweep, because someone has its Failures page open.
 * At most once per 15 seconds per project; if it cannot be queued, the sweep still does the work.
 */
export async function labelRunsNow(projectId: string) {
  try {
    if (await claimOnce(`labels:asked:${projectId}`, 15)) await inngest.send({ name: RUN_LABEL_EVENT, data: { projectId } });
  } catch (error) {
    console.warn("Run labelling could not be queued:", error);
  }
}

/** Every five minutes, asks each project with new steps to label its runs. */
export const labelRunsSweep = inngest.createFunction(
  { id: "label-runs-sweep", name: "Queue run labelling", retries: 1, triggers: [{ cron: "*/5 * * * *" }] },
  async ({ step }) => {
    // The label table is additive and created on first use, so no hand-run migration is needed.
    await step.run("ensure-table", ensureRunLabelsTable);
    const projects = await step.run("list-projects", projectsToLabel);
    if (projects.length) await step.sendEvent("queue-labels", projects.map((data) => ({ name: RUN_LABEL_EVENT, data })));
    await recordJobRun("label-runs-sweep");
    return { queued: projects.length };
  },
);
