// @vitest-environment node
// Runs the agent path queries against a real ClickHouse. Skipped unless CLICKHOUSE_URL is set:
//   CLICKHOUSE_URL=http://127.0.0.1:8123 npx vitest run src/lib/trace-paths.integration.test.ts
import { beforeAll, describe, expect, it } from "vitest";
import { getCostByModel, getCostByTool, listTraces, traceAgentPaths, traceGroupComparison, traceStats } from "./tinybird";
import { parseTraceFilters } from "./trace-filters";

const url = process.env.CLICKHOUSE_URL;
const NOW = Date.now();
const P = "proj_paths_test";

async function run(sql: string) {
  const res = await fetch(`${url}/?database=${process.env.CLICKHOUSE_DATABASE ?? "tracify"}`, {
    method: "POST", body: sql,
    headers: process.env.CLICKHOUSE_USER ? { Authorization: `Basic ${Buffer.from(`${process.env.CLICKHOUSE_USER}:${process.env.CLICKHOUSE_PASSWORD ?? ""}`).toString("base64")}` } : {},
  });
  if (!res.ok) throw new Error(await res.text());
}
const ts = (secondsAgo: number) => `toDateTime(${Math.floor(NOW / 1000) - secondsAgo})`;

// [type, tool, model, seconds ago, failed]; the first step is the run's root.
type Step = [string, string, string, number, boolean?];
async function insertRun(runId: string, agent: string, cost: number, steps: Step[], latencyMs = 100) {
  const values = steps.map(([type, tool, model, at, failed], i) =>
    `('${runId}-${i}','${runId}','${P}','${type}',${latencyMs},${i === 0 ? cost : 0},'${model}','${tool}','${i === 0 ? "" : `${runId}-0`}','${agent}','${failed ? "ToolError" : ""}',${ts(at)})`).join(",");
  await run(`INSERT INTO spans (spanId,runId,projectId,spanType,latencyMs,costUsd,modelId,toolName,parentSpanId,traceName,errorType,createdAt) VALUES ${values}`);
}

describe.skipIf(!url)("agent paths against ClickHouse", () => {
  beforeAll(async () => {
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${P}' SETTINGS mutations_sync = 2`);
    // Three runs take search -> model -> reply; one of them fails and one repeats search twice in a row.
    await insertRun("a1", "support", 0.02, [["agent", "", "", 60], ["tool", "search", "", 59], ["llm", "", "gpt-x", 58], ["tool", "reply", "", 57]], 1000);
    await insertRun("a2", "support", 0.04, [["agent", "", "", 50], ["tool", "search", "", 49], ["tool", "search", "", 48], ["llm", "", "gpt-x", 47], ["tool", "reply", "", 46, true]], 3000);
    await insertRun("a3", "support", 0.06, [["agent", "", "", 40], ["tool", "search", "", 39], ["llm", "", "gpt-x", 38], ["tool", "reply", "", 37]], 2000);
    // Same steps in another order is another path; the same steps under another agent is another path too.
    await insertRun("b1", "support", 0.5, [["agent", "", "", 30], ["llm", "", "gpt-x", 29], ["tool", "search", "", 28], ["tool", "reply", "", 27]]);
    await insertRun("c1", "billing", 0.1, [["agent", "", "", 20], ["tool", "search", "", 19], ["llm", "", "gpt-x", 18], ["tool", "reply", "", 17]]);
  });
  const filters = (extra: Record<string, string> = {}) => parseTraceFilters(new URLSearchParams({ from: String(NOW - 3_600_000), to: String(NOW), ...extra }), NOW);

  it("ranks paths by runs with their share, success rate, speed and cost", async () => {
    const { paths, totalPaths, totalRuns } = await traceAgentPaths(P, filters());
    expect(totalPaths).toBe(3);
    expect(totalRuns).toBe(5);
    const top = paths[0]!;
    expect(top).toMatchObject({ agent: "support", steps: ["tool:search", "llm:gpt-x", "tool:reply"], runs: 3, truncated: false, p50DurationMs: 2000, p95DurationMs: 3000 });
    expect(top.share).toBeCloseTo(0.6, 5);
    expect(top.successRate).toBeCloseTo(2 / 3, 5);
    expect(top.avgCostUsd).toBeCloseTo(0.04, 5);
    expect(top.sampleRunId).toBe("a3");
    expect(paths.slice(1).map((path) => [path.agent, path.steps[0], path.runs])).toEqual(expect.arrayContaining([["support", "llm:gpt-x", 1], ["billing", "tool:search", 1]]));
  });

  it("other filters narrow the runs that are counted", async () => {
    const { paths, totalRuns } = await traceAgentPaths(P, filters({ status: "healthy" }));
    expect(totalRuns).toBe(4);
    expect(paths[0]).toMatchObject({ runs: 2, successRate: 1 });
  });

  it("picking a path lists only the runs that took it", async () => {
    const { paths } = await traceAgentPaths(P, filters());
    const { rows } = await listTraces(P, filters({ path: paths[0]!.id, sort: "startedAt", dir: "asc" }));
    expect(rows.map((row) => row.runId)).toEqual(["a1", "a2", "a3"]);
  });
});

describe.skipIf(!url)("unknown costs against ClickHouse", () => {
  it("counts steps with no known cost per model, tool, compared group and path", async () => {
    const U = "proj_unknown_cost_test";
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${U}' SETTINGS mutations_sync = 2`);
    await run(`INSERT INTO spans (spanId,runId,projectId,spanType,latencyMs,costUsd,modelId,toolName,traceName,metadata,createdAt) VALUES
      ('u1','u','${U}','llm_call',1,0,'secret','','bot','{"costSource":"none"}',${ts(30)}),
      ('u2','u','${U}','tool_call',1,0,'','search','bot','{"costSource":"none"}',${ts(29)}),
      ('l1','l','${U}','llm_call',1,0,'local','','bot','{}',${ts(20)}),
      ('k1','k','${U}','llm_call',1,0.5,'known','','bot','{"costSource":"list"}',${ts(10)})`);
    const range = parseTraceFilters(new URLSearchParams({ from: String(NOW - 3_600_000), to: String(NOW) }), NOW);
    const count = (rows: { unknownCostSteps?: number }[], key: (row: never) => string) => Object.fromEntries(rows.map((row) => [key(row as never), row.unknownCostSteps]));
    expect(count(await getCostByModel(U), (row: { modelId: string }) => row.modelId)).toEqual({ secret: 1, local: 0, known: 0 });
    expect(count(await getCostByTool(U), (row: { toolName: string }) => row.toolName)).toEqual({ search: 1 });
    expect(count(await traceGroupComparison(U, range, "model"), (row: { key: string }) => row.key)).toEqual({ secret: 2, local: 0, known: 0 });
    expect(count((await traceAgentPaths(U, range)).paths, (row: { steps: string[] }) => row.steps[0]!)).toEqual({ "llm_call:secret": 2, "llm_call:local": 0, "llm_call:known": 0 });
  });
});

describe.skipIf(!url)("setup checks against ClickHouse", () => {
  const Q = "proj_setup_check_test";
  beforeAll(async () => {
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${Q}' SETTINGS mutations_sync = 2`);
    // A fresh project: the SDK setup check sends one step and no run_end, and the agent's own run is still going.
    await run(`INSERT INTO spans (spanId,runId,projectId,spanType,latencyMs,traceName,createdAt) VALUES
      ('d1','doctor_0123456789abcdef','${Q}','llm_call',1,'Uncoil setup check',${ts(30)}),
      ('o1','onboarding-5a5b','${Q}','llm_call',1,'Connection test',${ts(30)}),
      ('r1','real-run','${Q}','llm_call',5,'support-agent',${ts(30)})`);
  });

  it("does not count a setup check as a run still going", async () => {
    const stats = await traceStats(Q, parseTraceFilters(new URLSearchParams({ from: String(NOW - 3_600_000), to: String(NOW) }), NOW));
    expect(stats.traces).toBe(3);
    expect(stats.runningTraces).toBe(1); // only the real run
  });
});
