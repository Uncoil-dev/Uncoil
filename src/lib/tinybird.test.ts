import assert from "node:assert/strict";
import { register } from "node:module";
import test, { afterEach, beforeEach } from "node:test";

// tinybird.ts uses path aliases and extensionless relative imports that plain Node
// cannot resolve, so a resolve hook maps them to the real .ts files.
const root = new URL("../", import.meta.url).pathname;
const hooks = `
  export async function resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) {
      return next("file://${root}" + specifier.slice(2) + (/\\.[a-z]+$/.test(specifier) ? "" : ".ts"), context);
    }
    if (/^\\.\\.?\\//.test(specifier) && !/\\.[a-z]+$/.test(specifier) && context.parentURL?.endsWith(".ts")) {
      return next(specifier + ".ts", context);
    }
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));

const ENV_KEYS = ["CLICKHOUSE_URL", "CLICKHOUSE_USER", "CLICKHOUSE_PASSWORD"] as const;
const savedEnv: Record<string, string | undefined> = {};
for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
process.env.CLICKHOUSE_URL = "https://ch.example.test/";
process.env.CLICKHOUSE_USER = "reader";
process.env.CLICKHOUSE_PASSWORD = "pw" + "-" + "fake";

const { sqlString, IS_ERROR, ensureRunLabelsTable, failureImpact, RUN_LABELS_DDL, insertRunLabels, tinybirdRows, checkTinybirdHealth, analyticsBackend, exportAnalyticsPage, deleteProjectAnalytics, purgeExpiredAnalytics, findSubjectRuns, deleteRunAnalytics, getSpansForRun, getStoredSpanText, searchTraces, resolveTraceFlowFilters, listTraces, getDailyCosts, getCostByModel, getCostByTool, getCostByUser, getOrchestrationSavings, costBreakdown, traceTopicInputs } =
  await import("./tinybird.ts");

const { traceStats, traceHistogram, traceFacets } = await import("./tinybird.ts");
import { groupTraceTopics } from "./trace-topics.ts";

type Call = { url: string; init: RequestInit };
const realFetch = globalThis.fetch;
let calls: Call[];
let reply: (call: Call) => Response;

beforeEach(() => {
  calls = [];
  reply = () => Response.json({ data: [] });
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    const call = { url: String(url), init };
    calls.push(call);
    return reply(call);
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

test.after(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

test("sqlString escapes backslashes before quotes", () => {
  assert.equal(sqlString("plain"), "plain");
  assert.equal(sqlString("it's"), "it''s");
  assert.equal(sqlString("a\\b"), "a\\\\b");
  assert.equal(sqlString("\\'"), "\\\\''");
});

test("IS_ERROR matches error spans and spans with an error type", () => {
  assert.match(IS_ERROR, /spanType = 'error'/);
  assert.match(IS_ERROR, /errorType != ''/);
});

test("analyticsBackend reports clickhouse", () => {
  assert.equal(analyticsBackend(), "clickhouse");
});

test("tinybirdRows posts the query with auth and returns the data rows", async () => {
  reply = () => Response.json({ data: [{ n: 1 }, { n: 2 }] });
  const rows = await tinybirdRows<{ n: number }>("SELECT n FROM t  \n");
  assert.deepEqual(rows, [{ n: 1 }, { n: 2 }]);
  const [call] = calls;
  const url = new URL(call.url);
  assert.equal(url.origin + url.pathname, "https://ch.example.test/");
  assert.equal(url.searchParams.get("output_format_json_quote_64bit_integers"), "1");
  assert.ok(url.searchParams.get("database"));
  assert.equal(call.init.method, "POST");
  assert.equal(call.init.body, "SELECT n FROM t\nFORMAT JSON");
  const expected = "Basic " + Buffer.from("reader:" + "pw" + "-" + "fake").toString("base64");
  assert.equal((call.init.headers as Record<string, string>).Authorization, expected);
});

test("tinybirdRows throws with status and body on a failed response", async () => {
  reply = () => new Response("boom", { status: 500 });
  await assert.rejects(tinybirdRows("SELECT 1"), /Analytics query failed: 500 boom/);
});

test("requests fail fast when credentials are missing", async () => {
  delete process.env.CLICKHOUSE_PASSWORD;
  try {
    await assert.rejects(tinybirdRows("SELECT 1"), /CLICKHOUSE_USER and CLICKHOUSE_PASSWORD must be set/);
    assert.equal(calls.length, 0);
  } finally {
    process.env.CLICKHOUSE_PASSWORD = "pw" + "-" + "fake";
  }
});

test("checkTinybirdHealth resolves on ok and throws on a bad status", async () => {
  await checkTinybirdHealth();
  assert.match(String(calls[0].init.body), /SELECT 1 AS healthy\nFORMAT JSON$/);
  reply = () => new Response("", { status: 503 });
  await assert.rejects(checkTinybirdHealth(), /ClickHouse returned 503/);
});

test("exportAnalyticsPage escapes the project id, floors paging and picks the order", async () => {
  reply = () => Response.json({ data: [{ spanId: "s1" }] });
  const rows = await exportAnalyticsPage("spans", "p'1", 10.9, 5.5);
  assert.deepEqual(rows, [{ spanId: "s1" }]);
  const body = String(calls[0].init.body);
  assert.match(body, /projectId = 'p''1'/);
  assert.match(body, /ORDER BY createdAt, spanId LIMIT 5 OFFSET 10\n/);
  await exportAnalyticsPage("evaluation_scores", "p", 0);
  assert.match(String(calls[1].init.body), /ORDER BY createdAt, scoreId LIMIT 2000/);
  reply = () => new Response("", { status: 400 });
  await assert.rejects(exportAnalyticsPage("spans", "p", 0), /Analytics export failed: 400/);
});

test("searchTraces floors and clamps the day window and row limit to whole numbers", async () => {
  await searchTraces("p", { days: 1.5, limit: 2.5 });
  const body = String(calls[0].init.body);
  assert.match(body, /INTERVAL 1 DAY/);
  assert.match(body, /LIMIT 2\n/);
  await searchTraces("p", { days: 500, limit: 0.4 });
  assert.match(String(calls[1].init.body), /INTERVAL 90 DAY/);
  assert.match(String(calls[1].init.body), /LIMIT 1\n/);
});

test("getSpansForRun filters by run and project", async () => {
  await getSpansForRun("run'1", "proj1");
  assert.match(String(calls[0].init.body), /run''1/);
});

test("getStoredSpanText reads one span chunk and hides the internal start-time key", async () => {
  reply = () => Response.json({ data: [{ input: "in", output: "out", metadata: '{"uncoil.start_ms":42,"custom":7}' }] });
  const text = await getStoredSpanText("p", "run'1", "s1", 2);
  const sql = String(calls[0].init.body);
  assert.match(sql, /runId = 'run''1'/);
  assert.match(sql, /spanId = 's1' AND streamSequence = 2/);
  assert.deepEqual(text, { input: "in", output: "out", metadata: '{"custom":7}' });
  reply = () => Response.json({ data: [] });
  assert.equal(await getStoredSpanText("p", "r", "gone"), null);
});

test("getSpansForRun returns one row per re-sent span but keeps distinct stream chunks", async () => {
  await getSpansForRun("r", "p");
  assert.match(String(calls[0].init.body), /LIMIT 1 BY spanId, streamSequence/);
});

test("deleteProjectAnalytics issues one delete per table and surfaces failures", async () => {
  await deleteProjectAnalytics("p'1");
  assert.equal(calls.length, 3);
  assert.match(String(calls[0].init.body), /^ALTER TABLE spans DELETE WHERE projectId = 'p''1'$/);
  assert.match(String(calls[1].init.body), /^ALTER TABLE evaluation_scores DELETE/);
  assert.match(String(calls[2].init.body), /^ALTER TABLE run_labels DELETE WHERE projectId = 'p''1'$/);
  reply = () => new Response("", { status: 500 });
  await assert.rejects(deleteProjectAnalytics("p"), /Could not delete spans: 500/);
});

test("findSubjectRuns lists every listed person's whole runs, and tells empty sessions from shared ones", async () => {
  const answers = [
    [{ runId: "r1", matched: ["user'7"], runSessions: ["s1"], steps: "3", recent: 1 }, { runId: "r2", matched: ["user'7", "u8"], runSessions: [], steps: "2" }, { runId: "r3", matched: ["u8"], runSessions: ["s1", "s2"], steps: "1" }],
    [{ session: "s2", person: "bo", label: "Booking", allTags: ["vip"], traces: "1", steps: "4", cost: 0.5 }],
  ];
  reply = () => Response.json({ data: answers.shift() ?? [] });
  const found = await findSubjectRuns("p'1", { kind: "endUser", values: ["user'7", "u8"] });
  assert.match(String(calls[0].init.body), /WHERE projectId = 'p''1' AND endUserId IN \('user''7','u8'\)\)/);
  assert.match(String(calls[1].init.body), /projectId = 'p''1' AND sessionId IN \('s1','s2'\) AND runId NOT IN \(SELECT/);
  assert.deepEqual(found, {
    runs: [{ runId: "r1", steps: 3, subjects: ["user'7"], recent: true }, { runId: "r2", steps: 2, subjects: ["user'7", "u8"], recent: false }, { runId: "r3", steps: 1, subjects: ["u8"], recent: false }],
    sessionIds: ["s1"],
    sharedSessions: [{ sessionId: "s2", endUserId: "bo", traceName: "Booking", tags: ["vip"], traceCount: 1, spanCount: 4, totalCostUsd: 0.5 }],
  });
  await findSubjectRuns("p", { kind: "session", values: ["s1"] });
  assert.match(String(calls[2].init.body), /WHERE projectId = 'p' AND sessionId IN \('s1'\)\)/);
  await findSubjectRuns("p", { kind: "run", values: ["r'1"] });
  assert.match(String(calls[3].init.body), /WHERE projectId = 'p' AND runId IN \('r''1'\)\)/);
  // ClickHouse reads a result column named like a filtered column as that result, and refuses the whole query.
  for (const call of calls) assert.doesNotMatch(String(call.init.body), /AS (sessionId|endUserId|runId)\b/);
  // An empty id matches every step without one, which is everybody.
  await assert.rejects(findSubjectRuns("p", { kind: "endUser", values: ["u1", ""] }), /needs a value/);
  await assert.rejects(findSubjectRuns("p", { kind: "endUser", values: [] }), /needs a value/);
});

test("deleteRunAnalytics waits for each delete, clears labels again after the steps, and skips an empty list", async () => {
  await deleteRunAnalytics("p", []);
  assert.equal(calls.length, 0);
  await deleteRunAnalytics("p'1", ["r1", "r'2"]);
  const where = (column: string) => `WHERE projectId = 'p''1' AND ${column} IN ('r1','r''2')`;
  assert.deepEqual(calls.map((call) => String(call.init.body)), [
    `ALTER TABLE evaluation_scores DELETE ${where("traceId")}`, `ALTER TABLE run_labels DELETE ${where("runId")}`,
    `ALTER TABLE spans DELETE ${where("runId")}`, `ALTER TABLE run_labels DELETE ${where("runId")}`,
  ]);
  for (const call of calls) assert.match(String(call.url), /mutations_sync=1&max_query_size=8388608/);
  reply = () => new Response("", { status: 500 });
  await assert.rejects(deleteRunAnalytics("p", ["r1"]), /Could not delete evaluation_scores: 500/);
});

test("purgeExpiredAnalytics validates input and builds an IN list", async () => {
  await purgeExpiredAnalytics([], 30);
  assert.equal(calls.length, 0);
  await assert.rejects(purgeExpiredAnalytics(["a"], 0), /positive integer/);
  await assert.rejects(purgeExpiredAnalytics(["a"], 1.5), /positive integer/);
  await purgeExpiredAnalytics(["a", "b'c"], 30);
  assert.equal(calls.length, 3);
  assert.match(String(calls[0].init.body), /projectId IN \('a','b''c'\) AND createdAt < now\(\) - INTERVAL 30 DAY/);
  reply = () => new Response("", { status: 502 });
  await assert.rejects(purgeExpiredAnalytics(["a"], 7), /Could not purge spans: 502/);
});

test("purgeExpiredAnalytics leaves kept runs' steps and scores in place", async () => {
  await purgeExpiredAnalytics(["a", "b"], 7, [{ projectId: "b", runId: "run-1" }, { projectId: "b", runId: "run'2" }]);
  assert.match(String(calls[0].init.body), /ALTER TABLE spans DELETE WHERE projectId IN \('a','b'\) AND createdAt < now\(\) - INTERVAL 7 DAY AND \(projectId, runId\) NOT IN \(\('b','run-1'\),\('b','run''2'\)\)$/);
  assert.match(String(calls[1].init.body), /ALTER TABLE evaluation_scores DELETE .* AND \(projectId, traceId\) NOT IN \(\('b','run-1'\),\('b','run''2'\)\)$/);
  assert.match(String(calls[2].init.body), /ALTER TABLE run_labels DELETE .* AND \(projectId, runId\) NOT IN \(\('b','run-1'\),\('b','run''2'\)\)$/);
  assert.match(String(calls[0].url), /max_query_size=8388608/);
});

test("failureImpact compares with the period just before and reads latest labels only", async () => {
  reply = () => Response.json({ data: [{ failureType: "looped", runCount: "4", failedRunCount: "2", recoveredRuns: "1", userCount: "2", repliedRuns: "2", frustratedRuns: "1", totalCost: 0.5, wastedCost: 0.2, meanTimeToFail: 1500, previousRunCount: "1" }] });
  const day = 86_400_000;
  const result = await failureImpact("p'1", 10 * day, 11 * day);
  const [types, series] = calls.map((call) => String(call.init.body));
  assert.match(types, /FROM run_labels FINAL WHERE projectId = 'p''1' AND createdAt >= toDateTime\(777600\) AND createdAt < toDateTime\(950400\)/);
  assert.match(types, /countIf\(NOT createdAt >= toDateTime\(864000\)\) AS previousRunCount/);
  // No alias may reuse a column name, or ClickHouse nests one aggregate inside another.
  for (const column of ["runs", "failed", "recovered", "replied", "frustrated", "costUsd", "wastedAfterFailureUsd", "users"]) assert.doesNotMatch(types, new RegExp(`AS ${column}\\b`));
  assert.match(series, /toStartOfHour\(createdAt\) AS bucket/);
  assert.deepEqual(result.types[0], { failureType: "looped", runs: 4, failed: 2, recovered: 1, users: 2, replied: 2, frustrated: 1, costUsd: 0.5, wastedAfterFailureUsd: 0.2, avgTimeToFailMs: 1500, previousRuns: 1 });
  calls.length = 0;
  await failureImpact("p", 0, 30 * day);
  assert.match(String(calls[1].init.body), /toStartOfDay\(createdAt\) AS bucket/);
});

test("failureImpact creates the missing labels table or column and reads again instead of failing", async () => {
  let missing = true, oldLayout = true;
  reply = (call) => {
    if (/CREATE TABLE IF NOT EXISTS run_labels/.test(String(call.init.body))) { missing = false; return new Response(""); }
    if (/^ALTER TABLE run_labels ADD COLUMN IF NOT EXISTS/.test(String(call.init.body))) { oldLayout = false; return new Response(""); }
    if (missing) return new Response("Code: 60. DB::Exception: Unknown table run_labels. (UNKNOWN_TABLE)", { status: 404 });
    return oldLayout ? new Response("Code: 47. DB::Exception: Unknown expression identifier `steps`. (UNKNOWN_IDENTIFIER)", { status: 404 }) : Response.json({ data: [] });
  };
  calls.length = 0;
  const empty = { types: [], series: [], runs: [], pending: { runs: 0, failed: 0, ready: 0 } };
  assert.deepEqual(await failureImpact("p", 0, 86_400_000), empty);
  oldLayout = true;
  assert.deepEqual(await failureImpact("p", 0, 86_400_000), empty);
});

test("daily costs turn the string counts ClickHouse sends into numbers", async () => {
  reply = () => Response.json({ data: [{ day: "2026-12-11", totalCostUsd: 0.01, spanCount: "8" }] });
  assert.deepEqual(await getDailyCosts("p", 7), [{ day: "2026-12-11", totalCostUsd: 0.01, spanCount: 8 }]);
});

test("the run_labels layout in code matches clickhouse/run_labels.sql, and creating it is idempotent", async () => {
  const { readFileSync } = await import("node:fs");
  const file = readFileSync(new URL("../../clickhouse/run_labels.sql", import.meta.url), "utf8");
  const squash = (text: string) => text.replace(/--.*$/gm, "").replace(/\s+/g, " ").replace(/;\s*$/, "").trim();
  assert.equal(squash(RUN_LABELS_DDL), squash(file));
  await ensureRunLabelsTable();
  assert.match(String(calls[0].init.body), /^CREATE TABLE IF NOT EXISTS run_labels/);
});

test("deleting run labels before the table exists counts as done, other failures still throw", async () => {
  reply = (call) => /run_labels/.test(String(call.init.body)) ? new Response("Code: 60. DB::Exception: Table default.run_labels does not exist. (UNKNOWN_TABLE)", { status: 404 }) : new Response("");
  await deleteProjectAnalytics("p");
  calls.length = 0;
  await purgeExpiredAnalytics(["a"], 7);
  calls.length = 0;
  reply = () => new Response("Code: 241. MEMORY_LIMIT_EXCEEDED", { status: 500 });
  await assert.rejects(deleteProjectAnalytics("p"), /Could not delete spans: 500/);
});

test("insertRunLabels sends one JSON row per line and skips an empty batch", async () => {
  await insertRunLabels([]);
  assert.equal(calls.length, 0);
  const row = { projectId: "p", runId: "r1", failureType: "looped" } as Parameters<typeof insertRunLabels>[0][number];
  await insertRunLabels([row, { ...row, runId: "r2" }]);
  assert.match(String(calls[0].url), /INSERT\+INTO\+run_labels\+FORMAT\+JSONEachRow/);
  assert.deepEqual(String(calls[0].init.body).split("\n").map((line) => JSON.parse(line).runId), ["r1", "r2"]);
  calls.length = 0;
  await insertRunLabels([{ ...row, evidence: "half \uD83D whole 😀" }]);
  assert.equal(JSON.parse(String(calls[0].init.body)).evidence, "half \uFFFD whole 😀");
  reply = () => new Response("", { status: 500 });
  await assert.rejects(insertRunLabels([row]), /Could not save run labels: 500/);
});

test("a topic filter limits the list to that topic's runs and an unknown topic matches none", async () => {
  const row = (runId: string, firstInput: string) => ({ runId, firstInput, errorCount: 0, timeoutCount: 0, matched: 6 });
  reply = () => Response.json({ data: [
    ...["a1", "a2", "a3"].map((id) => row(id, "refund the order please")),
    ...["b1", "b2", "b3"].map((id) => row(id, "summarize the weather forecast")),
  ] });
  const base = { fromMs: 0, toMs: 60_000 };
  const { topics } = groupTraceTopics(
    ["a1", "a2", "a3"].map((runId) => ({ runId, input: "refund the order please", hasError: false }))
      .concat(["b1", "b2", "b3"].map((runId) => ({ runId, input: "summarize the weather forecast", hasError: false }))),
  );
  const refunds = topics.find((topic) => topic.runIds.includes("a1"))!;
  const resolved = await resolveTraceFlowFilters("p1", { ...base, topic: refunds.id });
  assert.deepEqual(resolved.topicRunIds, ["a1", "a2", "a3"]);

  reply = () => Response.json({ data: [] });
  calls = [];
  await listTraces("p1", resolved);
  assert.ok(calls.some((call) => String(call.init.body).includes("runId IN ('a1','a2','a3')")));
  calls = [];
  await listTraces("p1", await resolveTraceFlowFilters("p1", { ...base, topic: "deadbeef" }));
  assert.ok(calls.every((call) => !String(call.init.body).includes("runId IN ('")) && calls.some((call) => /AND 0\b/.test(String(call.init.body))));
});

const topicRows = (matched: number) => ["a1", "a2", "a3"].map((runId) => ({ runId, firstInput: "refund the order please", errorCount: 0, timeoutCount: 0, matched }))
  .concat(["b1", "b2", "b3"].map((runId) => ({ runId, firstInput: "summarize the weather forecast", errorCount: 0, timeoutCount: 0, matched })));
const refundsTopicId = () => groupTraceTopics(topicRows(6).map((row) => ({ runId: row.runId, input: row.firstInput, hasError: false }))).topics.find((topic) => topic.runIds.includes("a1"))!.id;

function useFakeRedis() {
  const store = new Map<string, string>();
  const saved = { url: process.env.REDIS_URL, client: globalThis.__uncoilRedisClient };
  process.env.REDIS_URL = "redis://cache.example.test:6379";
  globalThis.__uncoilRedisClient = { isOpen: true, on() {}, get: async (key: string) => store.get(key) ?? null, set: async (key: string, value: string) => { store.set(key, value); } } as never;
  return () => {
    if (saved.url === undefined) delete process.env.REDIS_URL; else process.env.REDIS_URL = saved.url;
    globalThis.__uncoilRedisClient = saved.client;
  };
}

test("a repeated topic resolve with the same inputs is answered from the cache", async () => {
  const restore = useFakeRedis();
  try {
    reply = () => Response.json({ data: topicRows(6) });
    const filters = { fromMs: 0, toMs: 60_000, topic: refundsTopicId() };
    const first = await resolveTraceFlowFilters("p-cache", filters);
    const queries = calls.length;
    assert.ok(queries > 0);
    const second = await resolveTraceFlowFilters("p-cache", { ...filters, page: 3 });
    assert.equal(calls.length, queries);
    assert.deepEqual(second.topicRunIds, first.topicRunIds);
    await resolveTraceFlowFilters("p-other", filters);
    assert.ok(calls.length > queries);
  } finally { restore(); }
});

test("a topic is flagged as sampled only when more traces matched than were read", async () => {
  const topic = refundsTopicId();
  reply = () => Response.json({ data: topicRows(2500) });
  const capped = await resolveTraceFlowFilters("p-sample", { fromMs: 0, toMs: 60_000, topic });
  assert.equal(capped.topicSampled, true);
  assert.equal((await listTraces("p-sample", capped)).sampled, true);
  reply = () => Response.json({ data: topicRows(6) });
  const whole = await resolveTraceFlowFilters("p-sample", { fromMs: 0, toMs: 60_000, topic });
  assert.equal(whole.topicSampled, false);
  assert.equal((await listTraces("p-sample", whole)).sampled, false);
});

test("cost and savings queries escape the project id and clamp the day window", async () => {
  const queries = [getDailyCosts, getCostByModel, getCostByTool, getCostByUser, getOrchestrationSavings];
  for (const query of queries) {
    calls.length = 0;
    await query("p' OR 1=1 --\\", Number.NaN);
    const sql = String(calls[0].init.body ?? decodeURIComponent(calls[0].url));
    assert.ok(sql.includes("projectId = 'p'' OR 1=1 --\\\\'"), `${query.name} escapes projectId`);
    assert.ok(sql.includes("INTERVAL 30 DAY"), `${query.name} falls back to 30 days for NaN`);
    calls.length = 0;
    await query("p", 100000);
    assert.ok(String(calls[0].init.body ?? decodeURIComponent(calls[0].url)).includes("INTERVAL 365 DAY"), `${query.name} caps the window`);
  }
});

test("costBreakdown ranks spend by coding session and by repo tag", async () => {
  const filters = { fromMs: Date.parse("2026-01-02"), toMs: Date.parse("2026-01-03") } as Parameters<typeof costBreakdown>[1];
  reply = (call) => {
    const sql = String(call.init.body);
    if (!sql.includes("AS field")) return Response.json({ data: [] });
    return Response.json({ data: [
      { field: "session", key: "sess-a", calls: 4, traces: 2, costUsd: 3.5, inputTokens: 900, outputTokens: 80, avgLatencyMs: 500 },
      { field: "repo", key: "repo:shop-api", calls: 4, traces: 2, costUsd: 3.5, inputTokens: 900, outputTokens: 80, avgLatencyMs: 500 },
    ] });
  };
  const result = await costBreakdown("proj_1", filters);
  assert.deepEqual(result.groups.session.map((row) => [row.key, row.costUsd]), [["sess-a", 3.5]]);
  assert.deepEqual(result.groups.repo.map((row) => [row.key, row.costUsd]), [["repo:shop-api", 3.5]]);
  const sql = calls.map((call) => String(call.init.body)).find((body) => body.includes("AS field")) ?? "";
  assert.ok(sql.includes("sessionId AS key"));
  assert.ok(sql.includes("arrayFirst(t -> startsWith(t, 'repo:'), tags) AS key"));
});

test("costBreakdown still answers when the cost inside tools cannot be read", async () => {
  const filters = { fromMs: Date.parse("2026-01-02"), toMs: Date.parse("2026-01-03") } as Parameters<typeof costBreakdown>[1];
  reply = (call) => {
    const sql = String(call.init.body);
    if (sql.includes("WITH RECURSIVE")) return new Response("Memory limit exceeded", { status: 500 });
    return Response.json({ data: sql.includes("AS totalInput") ? [{ totalCost: 3.5, steps: 4 }] : sql.includes("AS field") ? [{ field: "tool", key: "check", calls: 4, traces: 2, costUsd: 0 }] : [] });
  };
  const result = await costBreakdown("proj_1", filters);
  assert.equal(result.totals.costUsd, 3.5);
  assert.deepEqual(result.groups.tool.map((row) => [row.key, row.insideUsd]), [["check", undefined]]);
  assert.equal(result.insideKnown, false);
});

test("costBreakdown groups spend by a metadata key and keeps an (unset) bucket", async () => {
  const filters = { fromMs: Date.parse("2026-01-02"), toMs: Date.parse("2026-01-03") } as Parameters<typeof costBreakdown>[1];
  reply = (call) => {
    const sql = String(call.init.body);
    return Response.json({ data: sql.includes("(unset)") ? [{ key: "acme", calls: 3, traces: 2, costUsd: 1.5, inputTokens: 10, outputTokens: 5, avgLatencyMs: 40 }, { key: "(unset)", calls: 1, traces: 1, costUsd: 0.25, inputTokens: 1, outputTokens: 1, avgLatencyMs: 10 }] : [] });
  };
  const withKey = await costBreakdown("proj_1", filters, "customer");
  assert.equal(withKey.metadata?.key, "customer");
  assert.deepEqual(withKey.metadata?.rows.map((row) => [row.key, row.costUsd]), [["acme", 1.5], ["(unset)", 0.25]]);
  assert.ok(calls.some((call) => String(call.init.body).includes("JSONExtractRaw(metadata, 'customer')")));
  calls.length = 0;
  assert.equal((await costBreakdown("proj_1", filters, "bad'key")).metadata, null);
  assert.ok(!calls.some((call) => String(call.init.body).includes("(unset)")));
});

test("the slowest-step column skips wrapper steps and names the step", async () => {
  const listRow = { runId: "r1", traceName: "agent", startedAt: "2026-12-09 10:00:00", lastSeenAt: "2026-12-09 10:00:05", durationMs: 5000, spanCount: 3, errorCount: 0, totalCostUsd: 0, inputTokens: 0, outputTokens: 0, modelId: "", endUserId: "", sessionId: "", environment: "", release: "", tags: [], inputPreview: "", outputPreview: "" };
  reply = (call) => {
    const sql = String(call.init.body);
    if (sql.includes("AS x_slowestStepMs")) return Response.json({ data: [{ runId: "r1", x_slowestStepMs: "3200", x_slowestStepName: "search_docs" }] });
    return Response.json({ data: [listRow] });
  };
  calls = [];
  const { rows } = await listTraces("p1", { fromMs: 0, toMs: 60_000 }, { extras: ["slowestStepMs"] });
  const sql = calls.map((call) => String(call.init.body)).find((body) => body.includes("AS x_slowestStepMs"))!;
  assert.match(sql, /maxIf\(latencyMs, \(parentSpanId != '' AND .* != 'agent'\)\)/);
  assert.match(sql, /argMaxIf\(.*, latencyMs, \(parentSpanId != ''/);
  assert.equal(rows[0]!.slowestStepMs, 3200);
  assert.equal(rows[0]!.slowestStepName, "search_docs");
});

test("listTraces text search looks inside input, output and errors, limited to the selected range", async () => {
  reply = () => Response.json({ data: [] });
  calls = [];
  await listTraces("p1", { fromMs: 5_000, toMs: 60_000, query: "refund" });
  const body = String(calls[0].init.body);
  assert.match(body, /SELECT runId FROM spans WHERE projectId = 'p1' AND createdAt >= toDateTime\(5\) AND createdAt <= toDateTime\(60\) AND \(positionCaseInsensitive\(runId/);
  for (const column of ["input", "output", "errorMessage", "stackTrace"]) assert.match(body, new RegExp(`positionCaseInsensitive\\(${column}, 'refund'\\)`));
});

test("traceStats never reads a per-run column whose name an outer total reuses, which ClickHouse rejects as a nested aggregate", async () => {
  await traceStats("p1", {} as never);
  const sql = String(calls[0].init.body);
  const split = sql.indexOf("FROM (SELECT");
  const aliases = (part: string) => new Set([...part.matchAll(/\bAS (\w+)/g)].map((match) => match[1]));
  const outer = aliases(sql.slice(0, split));
  // `sum(x) AS x` is fine on its own; it breaks once another outer expression reads `x` and gets the total instead.
  const head = sql.slice(0, split);
  const reused = [...aliases(sql.slice(split))].filter((name) => outer.has(name) && (head.match(new RegExp(`\\b${name}\\b`, "g")) ?? []).length > 2);
  assert.deepEqual(reused, []);
});

test("the chart and the totals for the same filters read the traces once, and the next request reads again", async () => {
  reply = () => Response.json({ data: [{ bucket: "2026-12-01 00:00:00", traces: "3", errors: "1", finishedTraces: "3", p50DurationMs: 10 }], totals: { traces: "3", errors: "1", runningTraces: "0", p50DurationMs: 10 } });
  const filters = { fromMs: 0, toMs: 86_400_000 };
  const [stats, histogram] = await Promise.all([traceStats("p1", filters), traceHistogram("p1", filters)]);
  assert.equal(calls.length, 1);
  assert.equal(stats.traces, 3);
  assert.equal(histogram.buckets[0].traces, 3);
  await traceStats("p1", filters);
  assert.equal(calls.length, 2);
});

test("filter counts read the steps once when no checkbox is ticked", async () => {
  await traceFacets("p1", { fromMs: 0, toMs: 60_000 });
  assert.equal(calls.length, 1);
  assert.equal(String(calls[0].init.body).match(/FROM spans ARRAY JOIN/g)?.length, 1);
});

test("subsecond step order survives whole-second storage for single and batch inserts", async () => {
  const { ingestSpan, ingestSpanRows } = await import("./tinybird.ts");
  const { buildSampleSpans } = await import("./demo/sample-data.ts");
  const base = buildSampleSpans("p")[0];
  const step = (spanId: string, ms: string) => ({
    ...base, spanId, runId: "r", createdAt: "2026-01-01T12:00:00." + ms + "Z", metadata: { source: "test" },
  });
  await ingestSpan(step("a", "920"));
  await ingestSpanRows([step("z", "075")]);
  const rows = calls.map(({ init }) => {
    const row = JSON.parse(String(init.body));
    return { ...row, createdAt: "2026-01-01 12:00:00", metadata: JSON.stringify(row.metadata) };
  });
  reply = () => Response.json({ data: rows });
  const spans = await getSpansForRun("r", "p");
  assert.deepEqual(spans.map((span) => [span.spanId, span.createdAt]), [
    ["z", "2026-01-01 12:00:00.075"], ["a", "2026-01-01 12:00:00.920"],
  ]);
  assert.equal(JSON.parse(String(spans[0].metadata)).source, "test");
});

test("steps of the same millisecond show a parent before its children", async () => {
  const row = (spanId: string, parentSpanId: string) => ({ spanId, parentSpanId, runId: "r", createdAt: "2026-01-01 12:00:00", metadata: '{"uncoil.start_ms":42}' });
  // Broken data may hold two steps that name each other as parent; they must still come back once each.
  reply = () => Response.json({ data: [row("a-leaf", "m-tool"), row("m-tool", "z-root"), row("z-root", ""), row("loop1", "loop2"), row("loop2", "loop1")] });
  const ids = (await getSpansForRun("r", "p")).map((span) => span.spanId);
  assert.deepEqual(ids.filter((id) => !id.startsWith("loop")), ["z-root", "m-tool", "a-leaf"]);
  assert.equal(ids.length, 5);
});

test("a data export gives each step its exact start time and leaves out the storage key", async () => {
  reply = () => Response.json({ data: [{ spanId: "s1", createdAt: "2026-01-01 12:00:00", metadata: '{"custom":7,"uncoil.start_ms":42}' }] });
  assert.deepEqual(await exportAnalyticsPage("spans", "p", 0), [{ spanId: "s1", createdAt: "2026-01-01 12:00:00.042", metadata: '{"custom":7}' }]);
});

test("client metadata cannot override span timing or leak the storage key", async () => {
  const { ingestSpan, metadataKey } = await import("./tinybird.ts");
  assert.equal(metadataKey("uncoil.start_ms"), null);
  const { buildSampleSpans } = await import("./demo/sample-data.ts");
  await ingestSpan({ ...buildSampleSpans("p")[0], createdAt: "2026-01-01T12:00:00.042Z", metadata: { "uncoil.start_ms": 999, custom: 7 } });
  const row = JSON.parse(String(calls[0].init.body));
  reply = () => Response.json({ data: [{ ...row, createdAt: "2026-01-01 12:00:00", metadata: JSON.stringify(row.metadata) }] });
  const [step] = await getSpansForRun("r", "p");
  assert.equal(step.createdAt, "2026-01-01 12:00:00.042");
  assert.deepEqual(JSON.parse(String(step.metadata)), { custom: 7 });
});

test("costBreakdown counts failed runs, not runs that finished after a retry", async () => {
  const filters = { fromMs: Date.parse("2026-01-02"), toMs: Date.parse("2026-01-03") } as Parameters<typeof costBreakdown>[1];
  await costBreakdown("proj_1", filters);
  const totals = calls.map((call) => String(call.init.body)).find((body) => body.includes("AS erroredTraces")) ?? "";
  assert.match(totals, /errorCount > 0 AND NOT recovered/);
  assert.ok(!totals.includes(`uniqExactIf(runId, ${IS_ERROR})`));
});

test("topic inputs flag only runs that ended failed", async () => {
  reply = () => Response.json({ data: [
    { runId: "retried", firstInput: "a", errorCount: 1, recovered: 1, timeoutCount: 0, matched: 3 },
    { runId: "failed", firstInput: "b", errorCount: 1, recovered: 0, timeoutCount: 0, matched: 3 },
    { runId: "clean", firstInput: "c", errorCount: 0, recovered: 0, timeoutCount: 0, matched: 3 },
  ] });
  const { traces } = await traceTopicInputs("proj_1", { fromMs: 0, toMs: 1 } as Parameters<typeof traceTopicInputs>[1]);
  assert.deepEqual(traces.map((trace) => [trace.runId, trace.hasError]), [["retried", false], ["failed", true], ["clean", false]]);
});

test("topic error text is read only when asked, and only for the failed runs returned", async () => {
  reply = () => Response.json({ data: [
    { runId: "failed", firstInput: "b", errorCount: 1, recovered: 0, timeoutCount: 0, matched: 2, errorText: "it broke" },
    { runId: "clean", firstInput: "c", errorCount: 0, recovered: 0, timeoutCount: 0, matched: 2 },
  ] });
  const filters = { fromMs: 0, toMs: 1 } as Parameters<typeof traceTopicInputs>[1];
  const before = calls.length;
  await traceTopicInputs("proj_1", filters);
  assert.equal(calls.length - before, 1);
  const { traces } = await traceTopicInputs("proj_1", filters, { errors: true });
  assert.deepEqual(traces.map((trace) => trace.errorMessage), ["it broke", undefined]);
  const errorQuery = String(calls.at(-1)!.init.body);
  assert.match(errorQuery, /runId IN \('failed'\)/);
});
