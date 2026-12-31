import assert from "node:assert/strict";
import { test } from "node:test";
import { checkUsage } from "./backend-usage.mjs";

const run = (current_month, answer = { status: "success", value: "sent" }) => {
  const calls = [];
  const doFetch = async (url, init) => {
    calls.push({ path: new URL(url).pathname, body: init.body && JSON.parse(init.body) });
    return Response.json(calls.length === 1 ? { metrics: { databaseIoGb: { unit: "GB", usage: { current_day: 0, current_month } } } } : answer);
  };
  const result = checkUsage({ url: "https://backend.test", key: "k", now: new Date("2027-01-31T23:59:00Z"), doFetch });
  return { calls, result };
};

test("a quiet month never calls the backend's functions", async () => {
  const { calls, result } = run(0.2);
  assert.equal(await result, "below");
  assert.deepEqual(calls.map((call) => call.path), ["/api/v1/get_current_usage"]);
});

test("half of the allowance asks for the warning, for the UTC month", async () => {
  const { calls, result } = run(0.5);
  assert.equal(await result, "sent");
  assert.deepEqual(calls[1].body, { path: "databaseNotices:warn", args: { usedGb: 0.5, includedGb: 1, month: "2027-01" }, format: "json" });
});

test("a missing number or an unsent warning fails the job", async () => {
  await assert.rejects(run(undefined).result, /no database traffic number/);
  await assert.rejects(run(0.8, { status: "error", errorMessage: "x" }).result, /could not be sent/);
});
