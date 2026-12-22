// @vitest-environment node
// Runs the run labelling queries against a real ClickHouse. Skipped unless CLICKHOUSE_URL is set:
//   CLICKHOUSE_URL=http://127.0.0.1:8123 CLICKHOUSE_DATABASE=tracify_preview npx vitest run src/lib/run-labels.integration.test.ts
import { beforeAll, describe, expect, it } from "vitest";
import { labelProjectRuns } from "@/inngest/run-labels";
import { checkTinybirdHealth, ensureRunLabelsTable, failureImpact, getSpansForRun, insertRunLabels, runsToLabel } from "./tinybird";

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
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${P}' SETTINGS mutations_sync = 2`);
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
    expect((await page()).pending).toEqual({ runs: 2, failed: 2, ready: 0 });
    expect(await label()).toEqual({ labelled: 0, settled: false });
  });

  it("does not list a run again that is already counted as failed", async () => {
    await step("slow", "llm_call", 0.4);
    expect((await page()).pending).toEqual({ runs: 2, failed: 2, ready: 1 });
  });

  it("does not call a run a retry saved failed", async () => {
    await step("saved", "error", 3, "HTTPError");
    await step("saved", "run_end", 2);
    expect((await page()).pending).toEqual({ runs: 3, failed: 2, ready: 2 });
  });
});
