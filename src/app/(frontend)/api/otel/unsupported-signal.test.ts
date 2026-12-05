import assert from "node:assert/strict";
import test from "node:test";
import { POST as postLogs } from "./v1/logs/route.ts";
import { POST as postMetrics } from "./v1/metrics/route.ts";

const post = (body: BodyInit, contentType: string) =>
  new Request("http://localhost/api/otel/v1/x", { method: "POST", body, headers: { "content-type": contentType } });

test("logs: JSON body is accepted with the record count reported as rejected", async () => {
  const body = { resourceLogs: [{ scopeLogs: [{ logRecords: [{}, {}, {}] }, { logRecords: [{}] }] }] };
  const res = await postLogs(post(JSON.stringify(body), "application/json; charset=utf-8"));
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.partialSuccess.rejectedLogRecords, "4");
  assert.match(json.partialSuccess.errorMessage, /traces only/);
});

test("metrics: JSON body is accepted with data points counted across metric kinds", async () => {
  const body = {
    resourceMetrics: [{ scopeMetrics: [{ metrics: [{ gauge: { dataPoints: [{}, {}] } }, { sum: { dataPoints: [{}] } }] }] }],
  };
  const res = await postMetrics(post(JSON.stringify(body), "application/json"));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).partialSuccess.rejectedDataPoints, "3");
});

test("malformed JSON still gets a 200 with zero rejected", async () => {
  const res = await postLogs(post("{nope", "application/json"));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).partialSuccess.rejectedLogRecords, "0");
});

test("protobuf gets 415 with guidance", async () => {
  const res = await postMetrics(post(new Uint8Array([1, 2, 3]), "application/x-protobuf"));
  assert.equal(res.status, 415);
  assert.match((await res.json()).error, /http\/json/);
});
