// @vitest-environment node
// Runs the run labelling queries against a real ClickHouse. Skipped unless CLICKHOUSE_URL is set:
//   CLICKHOUSE_URL=http://127.0.0.1:8123 CLICKHOUSE_DATABASE=tracify_preview npx vitest run src/lib/run-labels.integration.test.ts
import { beforeAll, describe, expect, it, vi } from "vitest";
import { labelProjectRuns } from "@/inngest/run-labels";
import { buildSampleSpans } from "./demo/sample-data";
import { checkTinybirdHealth, deleteSampleData, ensureRunLabelsTable, failureImpact, getSpansForRun, ingestSpanRows, insertRunLabels, runsToLabel, sampleDataCounts } from "./tinybird";

const url = process.env.CLICKHOUSE_URL;
if (url && (!["127.0.0.1", "localhost"].includes(new URL(url).hostname) || process.env.CLICKHOUSE_DATABASE !== "tracify_preview")) {
  throw new Error("Use a disposable local ClickHouse and explicitly set CLICKHOUSE_DATABASE=tracify_preview");
}
const P = "proj_run_labels_test";
const DAY = 24 * 60;

async function run(sql: string) {
  const res = await fetch(`${url}/?database=tracify_preview`, { method: "POST", headers: { Authorization: `Basic ${Buffer.from(`${process.env.CLICKHOUSE_USER}:${process.env.CLICKHOUSE_PASSWORD}`).toString("base64")}` }, body: sql });
  if (!res.ok) throw new Error(await res.text());
}
let next = 0;
const step = (runId: string, spanType: string, minutesAgo: number, errorType = "") =>
  run(`INSERT INTO spans (spanId, runId, projectId, spanType, input, output, latencyMs, toolName, errorType, createdAt)
    VALUES ('s${next++}', '${runId}', '${P}', '${spanType}', 'in', 'out', 100, 'search', '${errorType}', now() - ${Math.round(minutesAgo * 60)})`);
const label = () => labelProjectRuns(P, { runs: (limit) => runsToLabel(P, limit), spans: (runId) => getSpansForRun(runId, P), save: insertRunLabels, check: checkTinybirdHealth });
async function page(minutes = DAY) {
  const { types, pending } = await failureImpact(P, Date.now() - minutes * 60_000, Date.now() + 1000);
  return { runs: types.reduce((sum, row) => sum + row.runs, 0), failed: types.reduce((sum, row) => sum + row.failed, 0), pending };
}
const none = { runs: 0, failed: 0, ready: 0 };

describe.skipIf(!url)("run labels against ClickHouse", () => {
  beforeAll(async () => {
    // A table from before the step count existed, holding a label for a run that has failed since.
    await run("DROP TABLE IF EXISTS run_labels");
    await ensureRunLabelsTable();
    await run("ALTER TABLE run_labels DROP COLUMN steps");
    await run(`ALTER TABLE spans DELETE WHERE projectId IN ('${P}', '${P}-live') SETTINGS mutations_sync = 2`);
  });

  it("labels again a run that was labelled before the step count existed", async () => {
    await step("old", "llm_call", 40);
    await step("old", "error", 20, "RateLimitError");
    await run(`INSERT INTO run_labels (projectId, runId, createdAt, status) VALUES ('${P}', 'old', now() - 2400, 'completed')`);
    expect(await page()).toEqual({ runs: 1, failed: 0, pending: { runs: 1, failed: 1, ready: 1 } });
    expect(await label()).toEqual({ labelled: 1, settled: true });
    expect(await page()).toEqual({ runs: 1, failed: 1, pending: none });
  });

  it("labels a quiet run as healthy, then as failed once a late step fails", async () => {
    await step("slow", "llm_call", 6);
    await label();
    expect(await page()).toEqual({ runs: 2, failed: 1, pending: none });
    await step("slow", "error", 0.5, "RateLimitError");
    expect((await page()).pending).toEqual({ runs: 1, failed: 1, ready: 1 });
    await label();
    expect(await page()).toEqual({ runs: 2, failed: 2, pending: none });
  });

  it("labels imported runs whose steps are weeks old", async () => {
    await step("imported", "tool_call", 20 * DAY, "HTTPError");
    await step("imported", "error", 20 * DAY - 1, "HTTPError");
    expect((await page()).pending).toEqual(none);
    expect((await page(30 * DAY)).pending).toEqual({ runs: 1, failed: 1, ready: 1 });
    await label();
    expect(await page(30 * DAY)).toEqual({ runs: 3, failed: 3, pending: none });
  });

  it("labels a run whose error text is cut inside an emoji, together with the other runs", async () => {
    for (let pad = 160; pad < 200; pad++) await step(`emoji${pad}`, "error", 25 * DAY, `${"x".repeat(pad)}😀 more text`);
    await step("normal", "error", 25 * DAY, "HTTPError");
    expect(await label()).toEqual({ labelled: 41, settled: true });
    expect(await page(30 * DAY)).toEqual({ runs: 44, failed: 44, pending: none });
  });

  it("reports a fresh failure before it can be labelled, and says nothing of a run still going", async () => {
    await step("going", "llm_call", 0);
    await step("stuck", "tool_call", 0, "HTTPError");
    await step("closed", "error", 0, "HTTPError");
    // "stuck" failed a step just now but has not ended, so it may still recover: only "closed" is a failure.
    expect((await page()).pending).toEqual({ runs: 1, failed: 1, ready: 0 });
    expect(await label()).toEqual({ labelled: 0, settled: false });
  });

  it("lists the newest runs behind each failure type, and only runs in the window", async () => {
    const list = async (minutes: number) => (await failureImpact(P, Date.now() - minutes * 60_000, Date.now() + 1000)).runs;
    expect((await list(DAY)).map((run) => run.runId)).toEqual(["slow", "old"]);
    expect((await list(DAY))[0]).toMatchObject({ status: "failed", evidence: expect.stringContaining("RateLimitError"), stepId: expect.stringMatching(/^s\d+$/), costUsd: 0 });
    // 44 failed runs in 30 days, 40 of them the same type.
    const month = await list(30 * DAY);
    const perType = Map.groupBy(month, (run) => run.failureType);
    expect(Math.max(...[...perType.values()].map((runs) => runs.length))).toBe(25);
    expect(month[0].runId).toBe("slow");
  });

  it("does not list a run again that is already counted as failed", async () => {
    await step("slow", "llm_call", 0.4);
    expect((await page()).pending).toEqual({ runs: 1, failed: 1, ready: 1 });
  });

  it("waits with a run that goes on after a failed OpenTelemetry step", async () => {
    // 20 seconds old, still open: the failed step has a parent and a 16-digit id, so it does not end the run.
    await run(`INSERT INTO spans (spanId, runId, projectId, spanType, parentSpanId, latencyMs, errorType, createdAt) VALUES
      ('00f067aa0ba902b7', 'otel-live', '${P}-live', 'error', 'b7ad6b7169203331', 5, 'ToolError', now() - 20)`);
    const [live] = await runsToLabel(`${P}-live`, 10);
    expect(live).toMatchObject({ runId: "otel-live", ready: false, failed: false });
  });

  it("does not call a run a retry saved failed", async () => {
    await step("saved", "error", 3, "HTTPError");
    await step("saved", "run_end", 2);
    expect((await page()).pending).toEqual({ runs: 2, failed: 1, ready: 2 });
  });
});

describe.skipIf(!url)("removing sample data against ClickHouse", () => {
  const MINE = "proj_sample_removal_test", OTHER = "proj_sample_other_test";
  const table = async (sql: string) => {
    const res = await fetch(`${url}/?database=tracify_preview`, { method: "POST", headers: { Authorization: `Basic ${Buffer.from(`${process.env.CLICKHOUSE_USER}:${process.env.CLICKHOUSE_PASSWORD}`).toString("base64")}` }, body: `${sql} FORMAT TabSeparated` });
    if (!res.ok) throw new Error(await res.text());
    return (await res.text()).trim().split("\n").filter(Boolean);
  };
  const hourAgo = Date.now() - 3_600_000;
  const sample = buildSampleSpans(MINE, hourAgo);
  // Real steps that look like the sample ones: same agent name, same content, and one mark or two in common.
  const lookalike = (runId: string, over: Partial<(typeof sample)[number]>) =>
    ({ ...sample[0], runId, spanId: `${runId}-step`, parentSpanId: "", environment: "production", tags: [], createdAt: new Date(hourAgo).toISOString(), ...over });
  const real = [
    lookalike("same-agent-name", {}),
    lookalike("own-sample-environment", { environment: "sample" }),
    lookalike("sample_own-prefix", { environment: "sample" }),
    lookalike("tagged-without-prefix", { environment: "sample", tags: ["sample-data"] }),
    lookalike(sample[0].runId, { spanId: "real-step-in-a-sample-run" }),
  ];
  const labelled = async (projectId: string) => new Set(await table(`SELECT runId FROM run_labels WHERE projectId = '${projectId}'`));
  const scored = async () => new Set(await table(`SELECT traceId FROM evaluation_scores WHERE projectId = '${MINE}'`));
  const settled = async () => {
    for (let i = 0; i < 100 && (await table("SELECT count() FROM system.mutations WHERE database = 'tracify_preview' AND NOT is_done"))[0] !== "0"; i++) await new Promise((r) => setTimeout(r, 100));
  };

  it("removes the sample steps, labels and scores, and nothing real", async () => {
    await ensureRunLabelsTable();
    for (const name of ["spans", "run_labels", "evaluation_scores"]) await run(`ALTER TABLE ${name} DELETE WHERE projectId IN ('${MINE}', '${OTHER}') SETTINGS mutations_sync = 2`);
    await ingestSpanRows([...sample, ...real, ...buildSampleSpans(OTHER, hourAgo)]);
    for (const projectId of [MINE, OTHER]) await labelProjectRuns(projectId, { runs: (limit) => runsToLabel(projectId, limit), spans: (runId) => getSpansForRun(runId, projectId), save: insertRunLabels, check: checkTinybirdHealth });
    const sampleRuns = [...new Set(sample.map((s) => s.runId))];
    // A label left behind by a removal that only took the steps.
    await run(`INSERT INTO run_labels (projectId, runId, createdAt, environment, status) VALUES ('${MINE}', 'sample_left-behind', now() - 3600, 'sample', 'failed')`);
    for (const id of [sampleRuns[1], "same-agent-name"]) await run(`INSERT INTO evaluation_scores (scoreId, projectId, traceId, createdAt) VALUES ('score-${id}', '${MINE}', '${id}', now())`);
    const others = await labelled(OTHER);
    expect((await labelled(MINE)).size).toBe(sampleRuns.length + 5);

    await deleteSampleData(MINE);
    await settled();

    expect((await table(`SELECT spanId FROM spans WHERE projectId = '${MINE}'`)).sort()).toEqual(real.map((s) => s.spanId).sort());
    expect(await labelled(MINE)).toEqual(new Set(real.map((s) => s.runId)));
    expect(await scored()).toEqual(new Set(["same-agent-name"]));
    expect(await sampleDataCounts(MINE)).toEqual({ sample: 0, total: real.length });
    expect(await labelled(OTHER)).toEqual(others);
    expect((await sampleDataCounts(OTHER)).sample).toBeGreaterThan(0);
  });

  it("leaves no label when a labelling pass saves the sample runs again during the removal", async () => {
    const spans = buildSampleSpans(MINE, hourAgo);
    await ingestSpanRows(spans);
    // Not the first sample run, which also holds a real step here and so keeps its label.
    const runId = spans.find((s) => s.runId !== spans[0].runId)!.runId;
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      // Just before the steps go: a pass that still sees them saves a label.
      if (String(init?.body).startsWith("ALTER TABLE spans DELETE")) await realFetch(`${url}/?database=tracify_preview`, { method: "POST", headers: init!.headers, body: `INSERT INTO run_labels (projectId, runId, createdAt, environment, status) VALUES ('${MINE}', '${runId}', now(), 'sample', 'failed')` });
      return realFetch(input, init);
    });
    await deleteSampleData(MINE);
    vi.restoreAllMocks();
    await settled();
    expect(await labelled(MINE)).toEqual(new Set(real.map((s) => s.runId)));
  });
});
