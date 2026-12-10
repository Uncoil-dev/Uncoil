import assert from "node:assert/strict";
import test from "node:test";
import { agentRows, agentTableRange, errorRate } from "./agent-table.ts";

const run = (traceName: string, durationMs: number, errorCount = 0, totalCostUsd = 0.01) => ({ traceName, durationMs, errorCount, totalCostUsd });

test("agentRows groups runs by trace name with error counts, cost and percentiles, busiest first", () => {
  const rows = agentRows([run("refund", 100), run("refund", 300, 1), run("refund", 200), run("search", 50), run("", 10)]);
  assert.deepEqual(rows.map((row) => row.name), ["refund", "search"]);
  assert.equal(rows[0]!.runs, 3);
  assert.equal(rows[0]!.failedRuns, 1);
  assert.equal(rows[0]!.p50DurationMs, 200);
  assert.equal(rows[0]!.p99DurationMs, 300);
  assert.ok(Math.abs(rows[0]!.costUsd - 0.03) < 1e-9);
  assert.equal(errorRate(rows[0]!), 1 / 3);
});

test("agentRows caps the list and errorRate is 0 without runs", () => {
  const many = Array.from({ length: 12 }, (_, i) => run(`agent-${i}`, 10));
  assert.equal(agentRows(many).length, 8);
  assert.equal(errorRate({ runs: 0, failedRuns: 0 }), 0);
});

test("agentTableRange spans seven days", () => {
  const { fromMs, toMs } = agentTableRange(1_000_000_000_000);
  assert.equal(toMs - fromMs, 7 * 86_400_000);
});
