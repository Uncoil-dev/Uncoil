// @vitest-environment node
// Runs the agent path queries against a real ClickHouse. Skipped unless CLICKHOUSE_URL is set:
//   CLICKHOUSE_URL=http://127.0.0.1:8123 npx vitest run src/lib/trace-paths.integration.test.ts
import { beforeAll, describe, expect, it } from "vitest";
import { errorGroupOfRun } from "./fix-check";
import { windowStats } from "./cost-change-data";
import { backfillRuns, exportAnalyticsPage, getCostByModel, getCostByTool, listTraces, searchTraces, traceAgentMap, traceAgentPaths, traceAgentTable, traceAgentVersions, traceGroupComparison, traceStats } from "./tinybird";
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

  it("names a run after its root step, also when a step inside began in the same second", async () => {
    const project = `${P}_names`;
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${project}' SETTINGS mutations_sync = 2`);
    // The steps inside are stored first and sort before the root by id, so only the root rule can pick the name.
    for (const [runId, prompt] of [["n1", "Sell lights"], ["n2", "Sell bikes"]]) {
      await run(`INSERT INTO spans (spanId,runId,projectId,spanType,modelId,parentSpanId,traceName,input,createdAt) VALUES ('${runId}-a','${runId}','${project}','llm_call','gpt-x','${runId}-z','model_request','[{"role":"system","content":"${prompt}"}]',${ts(600)})`);
      await run(`INSERT INTO spans (spanId,runId,projectId,spanType,parentSpanId,traceName,createdAt) VALUES ('${runId}-z','${runId}','${project}','run_end','','sales',${ts(600)})`);
    }
    expect((await listTraces(project, filters())).rows.map((row) => row.traceName)).toEqual(["sales", "sales"]);
    expect((await searchTraces(project, {})).map((row) => row.traceName)).toEqual(["sales", "sales"]);
    expect((await traceAgentTable(project, filters())).map((row) => [row.name, row.runs])).toEqual([["sales", 2]]);
    expect((await traceAgentPaths(project, filters())).paths.map((path) => path.agent)).toEqual(["sales"]);
    expect((await traceAgentVersions(project, filters())).map((row) => row.agent)).toEqual(["sales"]);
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
    expect(count((await traceAgentPaths(U, range)).paths, (row: { steps: string[] }) => row.steps[0]!)).toEqual({ "llm:secret": 2, "llm:local": 0, "llm:known": 0 });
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

describe.skipIf(!url)("steps inside one second against ClickHouse", () => {
  const S = "proj_second_test";
  const second = Math.floor(NOW / 1000) - 600;
  // [id, type, tool or model, start in ms, latency, parent, error]. Ids and names run against the start order on purpose.
  type Quick = [string, string, string, number | null, number, string?, string?];
  const insertQuick = (runId: string, agent: string, steps: Quick[]) => run(`INSERT INTO spans (spanId,runId,projectId,spanType,toolName,modelId,latencyMs,parentSpanId,traceName,input,output,errorType,errorMessage,metadata,createdAt) VALUES ${steps.map(([id, type, name, ms, latency, parent = "", error = ""]) =>
    `('${id}','${runId}','${S}','${type}','${type === "llm" ? "" : name}','${type === "llm" ? name : ""}',${latency},'${parent}','${agent}','${id} in','${id} out','${error}','${error && `${name} broke`}','${ms === null ? "{}" : `{"note":"${id}","uncoil.start_ms":${ms}}`}',toDateTime(${second}))`).join(",")}`);
  const filters = parseTraceFilters(new URLSearchParams({ from: String(NOW - 3_600_000), to: String(NOW) }), NOW);
  const pathOf = async (agent: string) => (await traceAgentPaths(S, filters)).paths.filter((path) => path.agent === agent);

  beforeAll(async () => {
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${S}' SETTINGS mutations_sync = 2`);
    await insertQuick("quick", "quick", [["z0", "agent", "root", 10, 900], ["y1", "tool", "search", 20, 30, "z0", "FirstError"], ["x2", "llm", "gpt", 60, 300, "z0"], ["w3", "tool", "reply", 400, 20, "z0", "SecondError"], ["v4", "llm", "gpt", 450, 200, "z0"]]);
    // Two tools launched together finish the race in either order.
    await insertQuick("side-1", "side", [["a0", "agent", "root", 0, 900], ["a1", "llm", "gpt", 5, 100, "a0"], ["a2", "tool", "weather", 110, 300, "a0"], ["a3", "tool", "news", 112, 300, "a0"], ["a4", "llm", "sum", 420, 100, "a0"]]);
    await insertQuick("side-2", "side", [["b0", "agent", "root", 0, 900], ["b1", "llm", "gpt", 5, 100, "b0"], ["b2", "tool", "news", 109, 300, "b0"], ["b3", "tool", "weather", 110, 300, "b0"], ["b4", "llm", "sum", 420, 100, "b0"]]);
    // A range that starts mid-run can leave only the closing marker or stream chunks.
    await insertQuick("end-only", "tail", [["e0", "run_end", "tail", 500, 900]]);
    await run(`INSERT INTO spans (spanId,runId,projectId,spanType,traceName,isStreamChunk,createdAt) VALUES ('c0','chunk-only','${S}','llm','tail',true,toDateTime(${second}))`);
    // Steps stored without milliseconds.
    await insertQuick("old", "old", [["o0", "agent", "root", null, 900], ["o1", "tool", "zebra", null, 30, "o0"], ["o2", "tool", "ant", null, 30, "o0"]]);
  });

  it("lists a path in start order", async () => {
    expect((await pathOf("quick")).map((path) => path.steps)).toEqual([["tool:search", "llm:gpt", "tool:reply", "llm:gpt"]]);
  });

  it("keeps runs whose parallel steps start in another order on one path", async () => {
    expect((await pathOf("side")).map((path) => [path.steps, path.runs])).toEqual([[["llm:gpt", "tool:news", "tool:weather", "llm:sum"], 2]]);
  });

  it("leaves out runs without an ordinary step and still lists the others", async () => {
    expect(await pathOf("tail")).toEqual([]);
    expect(await pathOf("quick")).toHaveLength(1);
  });

  it("orders steps stored without milliseconds by name", async () => {
    expect((await pathOf("old")).map((path) => path.steps)).toEqual([["tool:ant", "tool:zebra"]]);
  });

  it("draws the agent map from the first step that started", async () => {
    const { edges } = await traceAgentMap(S, { ...filters, facets: { traceName: ["quick"] } });
    expect(edges.find((edge) => edge.source === "agent:root")?.target).toBe("tool:search");
    expect(edges.find((edge) => edge.target === "__end__")?.source).toBe("llm:gpt");
  });

  it("names the failure that came first", async () => {
    const { rows } = await listTraces(S, { ...filters, facets: { traceName: ["quick"] } }, { extras: ["firstErrorType", "firstErrorMessage"], meta: ["note"] });
    expect(rows[0]).toMatchObject({ firstErrorType: "FirstError", firstErrorMessage: "search broke", meta: { note: "z0" } });
    await insertQuick("only-first", "one", [["q1", "tool", "search", 20, 30, "", "FirstError"]]);
    expect(await errorGroupOfRun(S, "quick")).toBe(await errorGroupOfRun(S, "only-first"));
  });

  it("gives evaluators the last step that started, the same one with and without text", async () => {
    const scan = await backfillRuns(S, NOW - 3_600_000, NOW, 10);
    expect(scan.rows.find((row) => row.runId === "quick")).toMatchObject({ spanId: "v4", spanType: "llm" });
    const { rows } = await backfillRuns(S, NOW - 3_600_000, NOW, 10, ["quick"]);
    expect(rows).toMatchObject([{ spanId: "v4", spanType: "llm", modelId: "gpt", input: "v4 in", output: "v4 out" }]);
  });

  it("exports steps in start order with their exact time", async () => {
    const rows = (await exportAnalyticsPage("spans", S, 0)).filter((row) => row.runId === "quick");
    expect(rows.map((row) => row.spanId)).toEqual(["z0", "y1", "x2", "w3", "v4"]);
    expect(String(rows[1]!.createdAt)).toMatch(/\.020$/);
  });

  it("counts the step names our help pages teach the same as the ones the integrations send", async () => {
    const S = "proj_step_names_test";
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${S}' SETTINGS mutations_sync = 2`);
    await run(`INSERT INTO spans (spanId,runId,projectId,spanType,latencyMs,costUsd,modelId,toolName,parentSpanId,traceName,input,createdAt) VALUES
      ('s1','s','${S}','llm',1,0.5,'gpt-x','draft reply','s0','bot','',${ts(30)}),
      ('s2','s','${S}','llm_call',1,0.25,'gpt-x','','s0','bot','',${ts(29)}),
      ('s3','s','${S}','tool',1,0,'','search','s0','bot','a',${ts(28)}),
      ('s4','s','${S}','tool_call',1,0,'','search','s0','bot','b',${ts(27)}),
      ('s0','s','${S}','run_end',1,0,'','bot','','bot','',${ts(26)}),
      ('e0','e','${S}','error',1,0,'','bot','','bot','',${ts(25)})`);
    expect((await getCostByModel(S)).map((row) => [row.modelId, row.spanCount, row.totalCostUsd])).toEqual([["gpt-x", 2, 0.75]]);
    expect((await getCostByTool(S)).map((row) => [row.toolName, row.spanCount])).toEqual([["search", 2]]);
    expect((await windowStats(S, NOW - 3_600_000, NOW)).tools.map((row) => [row.tool, row.calls])).toEqual([["search", 2]]);
  });
});
