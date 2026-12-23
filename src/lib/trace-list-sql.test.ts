import assert from "node:assert/strict";
import test from "node:test";
import { closedEarlierSql, ERROR_COUNT_EXPR, errorStepsSql, failedRunIdsSql, FAILED_RUN, leanAggregate, inPageOrder, isLeanSort, leanCountSql, leanPageSql, pageRowsSql } from "./trace-list-sql.ts";

const closedEarlier = closedEarlierSql("projectId = 'p'", 1_000);
const HEAVY = ["input", "output", "metadata", "tags", "traceName", "modelId", "errorMessage"];

test("the lean row never reads the large text columns", () => {
  for (const column of HEAVY) assert.ok(!new RegExp(`\\b${column}\\b`).test(leanAggregate(closedEarlier)), `${column} must not be in the lean row`);
});

test("only sorts the lean row can answer take the fast path", () => {
  for (const id of ["startedAt", "latency", "cost", "tokens", "errors", "steps", "status"]) assert.ok(isLeanSort(id), id);
  for (const id of ["name", "input", "output", "model", "tags", "meta:x"]) assert.ok(!isLeanSort(id), id);
});

test("the page query orders, then limits, with a stable tie-break and the right offset", () => {
  const sql = leanPageSql({ where: "projectId = 'p'", closedEarlier, having: "HAVING errorCount > 0", sortColumn: "startedAt", direction: "DESC", pageSize: 50, page: 3 });
  assert.match(sql, /HAVING errorCount > 0/);
  assert.match(sql, /ORDER BY startedAt DESC, runId LIMIT 50 OFFSET 150/);
});

test("the count is a plain distinct count unless a HAVING filter needs trace totals", () => {
  assert.match(leanCountSql({ where: "projectId = 'p'", closedEarlier, having: "" }), /uniqExact\(runId\)/);
  assert.match(leanCountSql({ where: "projectId = 'p'", closedEarlier, having: "HAVING durationMs >= 5" }), /HAVING durationMs >= 5/);
});

test("the page rows keep the same filters and quote every run id", () => {
  const sql = pageRowsSql({ aggregate: "runId", where: "projectId = 'p'", runIds: ["a", "b'c"], quote: (v) => v.replace(/'/g, "\\'") });
  assert.match(sql, /WHERE projectId = 'p' AND runId IN \('a','b\\'c'\) /);
  assert.match(sql, /GROUP BY runId$/);
});

test("rows come back in the order the page query chose, and a missing row is skipped", () => {
  const rows = [{ runId: "b" }, { runId: "a" }];
  assert.deepEqual(inPageOrder(["a", "x", "b"], rows).map((r) => r.runId), ["a", "b"]);
});

test("the lean row carries the recovered flag that failed-run counts read", () => {
  assert.match(leanAggregate(closedEarlier), /AS recovered\b/);
  assert.match(FAILED_RUN, /\brecovered\b/);
});

test("a failure that bubbles up to the run is counted once, not once per failed parent", () => {
  // Checked against ClickHouse: failed step + failed root = 1, root > agent > tool all failed = 1, two caught failures = 2.
  assert.match(ERROR_COUNT_EXPR, /NOT has\(groupArrayIf\(parentSpanId, \(spanType = 'error' OR errorType != ''\)\), id\)/);
  assert.match(ERROR_COUNT_EXPR, /groupArrayIf\(spanId, \(spanType = 'error' OR errorType != ''\)\)/);
});

test("error groups exclude propagated parents inside each filtered run", () => {
  const sql = errorStepsSql("projectId = 'p'", "projectId = 'p' AND runId = 'r'", "HAVING durationMs > 50", closedEarlier);
  assert.match(sql, /groupArrayIf\(parentSpanId, .* AS failedParents/);
  assert.match(sql, /GROUP BY runId\s+HAVING durationMs > 50 AND errorCount > 0/);
  // ClickHouse requires an explicit alias when joined_subquery_requires_alias is enabled.
  assert.match(sql, /\) AS failedRuns USING \(runId\)/);
  assert.ok(sql.includes("NOT has(failedParents, spanId)"));
  assert.ok(sql.includes("AS runRecovered"));
  assert.ok(errorStepsSql("1", "1", "", closedEarlier).includes("HAVING errorCount > 0"));
});

test("terminal membership aggregates all spans in the supplied scope before filtering outcomes", () => {
  const sql = failedRunIdsSql("projectId = 'p' AND createdAt >= toDateTime(1) AND createdAt <= toDateTime(2)", closedEarlier);
  assert.ok(sql.includes(ERROR_COUNT_EXPR));
  assert.ok(sql.includes("argMaxIf(spanType, toUnixTimestamp(createdAt) * 1000 + latencyMs + if(parentSpanId = '', 1000, 0)"));
  assert.match(sql, /GROUP BY runId\s+\) AS runOutcomes WHERE \(errorCount > 0 AND NOT recovered AND NOT running\)/);
});
