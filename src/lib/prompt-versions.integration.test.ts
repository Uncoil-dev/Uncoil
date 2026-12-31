// @vitest-environment node
// Runs the prompt version queries against a real ClickHouse. Skipped unless CLICKHOUSE_URL is set:
//   CLICKHOUSE_URL=http://127.0.0.1:8123 npx vitest run src/lib/prompt-versions.integration.test.ts
import { beforeAll, describe, expect, it } from "vitest";
import { listTraces, traceAgentVersions } from "./tinybird";
import { parseTraceFilters } from "./trace-filters";

const url = process.env.CLICKHOUSE_URL;
const NOW = Date.now();
const P = "proj_versions_test";

async function run(sql: string) {
  const res = await fetch(`${url}/?database=${process.env.CLICKHOUSE_DATABASE ?? "uncoil"}`, {
    method: "POST", body: sql,
    headers: process.env.CLICKHOUSE_USER ? { Authorization: `Basic ${Buffer.from(`${process.env.CLICKHOUSE_USER}:${process.env.CLICKHOUSE_PASSWORD ?? ""}`).toString("base64")}` } : {},
  });
  if (!res.ok) throw new Error(await res.text());
}
const ts = (secondsAgo: number) => `toDateTime(${Math.floor(NOW / 1000) - secondsAgo})`;
const quote = (value: string) => `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

// Each run is a root step plus one model step per [model, input]; `failed` marks the last model step as an error.
async function insertRun(runId: string, agent: string, at: number, calls: Array<[string, unknown]>, failed = false) {
  const root = `('${runId}-0','${runId}','${P}','agent','',100,0.01,'','','${agent}','',${ts(at)})`;
  const steps = calls.map(([model, input], i) =>
    `('${runId}-${i + 1}','${runId}','${P}','llm',${quote(JSON.stringify(input))},50,0,'${model}','${runId}-0','${agent}','${failed && i === calls.length - 1 ? "ModelError" : ""}',${ts(at - 1)})`);
  await run(`INSERT INTO spans (spanId,runId,projectId,spanType,input,latencyMs,costUsd,modelId,parentSpanId,traceName,errorType,createdAt) VALUES ${[root, ...steps].join(",")}`);
}
const chat = (system: string) => [{ role: "system", content: system }, { role: "user", content: "Where is my order?" }];

describe.skipIf(!url)("prompt versions against ClickHouse", () => {
  beforeAll(async () => {
    await run(`ALTER TABLE spans DELETE WHERE projectId = '${P}' SETTINGS mutations_sync = 2`);
    // Version 1: a classifier and the main prompt. Only the order number differs between runs, so it is one version.
    await insertRun("s1", "support", 60, [["mini", chat("Classify the request.")], ["gpt-x", chat("You are support. Order 123 is open.")]]);
    await insertRun("s2", "support", 50, [["mini", chat("Classify the request.")], ["gpt-x", chat("You are support. Order 456 is open.")]], true);
    // A fallback prompt used once is not a change.
    await insertRun("s2b", "support", 45, [["mini", chat("Classify the request.")], ["gpt-x", chat("Apologise and hand over to a human.")]]);
    // Version 2: the main prompt was reworded. The same text sent as a top-level system field or as text blocks is the same prompt.
    await insertRun("s3", "support", 40, [["mini", chat("Classify the request.")], ["gpt-x", { system: "You are support. Be brief.", messages: [] }]]);
    // A step seen for the first time is not a change either.
    await insertRun("s4", "support", 30, [["mini", chat("Classify the request.")], ["gpt-x", [{ role: "system", content: [{ type: "text", text: "You are support. Be brief." }] }]], ["judge", chat("Grade the answer.")]]);
    // A responses-style call carries its prompt as instructions; an agent with no prompt at all has no versions.
    await insertRun("w1", "writer", 20, [["gpt-x", { instructions: "Write a short reply.", input: "hi" }]]);
    // The SDK shortened the same long prompt in two ways. That is no new version.
    for (const [i, kept] of ["Long rules. … [truncated 900 chars] … Be kind.", "Long … [truncated 1200 chars] … kind."].entries()) for (const run of [1, 2]) await insertRun(`l${i}${run}`, "long", 15 - i * 5 - run, [["gpt-x", chat(kept)]]);
    await insertRun("b1", "billing", 10, [["gpt-x", [{ role: "user", content: "hi" }]]]);
  });
  const filters = (extra: Record<string, string> = {}) => parseTraceFilters(new URLSearchParams({ from: String(NOW - 3_600_000), to: String(NOW), ...extra }), NOW);

  it("splits each agent's runs at the time a prompt changed, newest version first", async () => {
    const agents = await traceAgentVersions(P, filters());
    expect(agents.map((agent) => agent.agent)).toEqual(["support", "writer"]);
    const [latest, first] = agents[0]!.versions;
    expect(agents[0]!.totalVersions).toBe(2);
    expect(latest).toMatchObject({ number: 2, runs: 2, successRate: 1, sampleRunId: "s4", prompts: [{ step: "gpt-x", preview: "You are support. Be brief." }] });
    expect(first).toMatchObject({ number: 1, runs: 3 });
    expect(first!.successRate).toBeCloseTo(2 / 3, 5);
    expect(first!.prompts.map((prompt) => [prompt.step, prompt.preview])).toEqual([["gpt-x", "You are support. Order 123 is open."], ["mini", "Classify the request."]]);
    expect(new Date(latest!.startedAt).getTime()).toBeGreaterThan(new Date(first!.startedAt).getTime());
    expect(agents[1]!.versions[0]!.prompts[0]!.preview).toBe("Write a short reply.");
  });

  it("other filters change the counts but not where versions start", async () => {
    const agents = await traceAgentVersions(P, filters({ status: "error" }));
    const support = agents.find((agent) => agent.agent === "support")!;
    expect(support.versions.map((version) => [version.number, version.runs])).toEqual([[2, 0], [1, 1]]);
  });

  it("picking a version lists only the runs that ran on it", async () => {
    const [support] = await traceAgentVersions(P, filters());
    const { rows } = await listTraces(P, filters({ version: support!.versions[0]!.id, sort: "startedAt", dir: "asc" }));
    expect(rows.map((row) => row.runId)).toEqual(["s3", "s4"]);
  });
});
