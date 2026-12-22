// @vitest-environment node
// Runs the setup check's query against a real ClickHouse. Skipped unless CLICKHOUSE_URL is set:
//   CLICKHOUSE_URL=http://127.0.0.1:8123 CLICKHOUSE_USER=default CLICKHOUSE_PASSWORD=local npx vitest run src/lib/newest-agent-run.integration.test.ts
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newestAgentRun, newestOtherRun } from "./newest-agent-run";
import { deleteProjectAnalytics, ingestSpan } from "./tinybird";

let P = "";
const ME = { source: "my-folder" };
const NOW = Date.now();
type Step = { type: string; tool?: string; input?: unknown; output?: unknown; model?: string; metadata?: Record<string, unknown>; environment?: string };

/** Stores one run whose steps start 1 ms apart, `secondsAgo` before now. */
async function add(runId: string, secondsAgo: number, steps: Step[]) {
  for (const [i, step] of steps.entries()) {
    await ingestSpan({
      spanId: `${runId}-${i}`, runId, projectId: P, spanType: step.type, input: JSON.stringify(step.input ?? ""), output: JSON.stringify(step.output ?? ""), attachments: "[]", latencyMs: 1, costUsd: 0,
      modelId: step.model ?? "", toolName: step.tool ?? "", parentSpanId: "", metadata: { "uncoil.source": "my-folder", ...step.metadata }, sessionId: "", endUserId: "", environment: step.environment ?? "", release: "", tags: [], traceName: "support",
      inputTokens: 0, outputTokens: 0, ttftMs: 0, retryCount: 0, errorType: "", errorMessage: "", isStreamChunk: false, streamSequence: 0, streamFinal: true, payloadFormat: "json", stackTrace: "", timedOut: false, timeoutMs: 0,
      createdAt: new Date(NOW - secondsAgo * 1000 + i).toISOString(),
    } as Parameters<typeof ingestSpan>[0]);
  }
}
const ask = [{ role: "user", content: "refund" }];
const llm = (input: unknown): Step => ({ type: "llm_call", input });

describe.skipIf(!process.env.CLICKHOUSE_URL)("newestAgentRun against ClickHouse", () => {
  beforeEach(() => { P = `proj_newest_run_${crypto.randomUUID()}`; });
  afterEach(() => deleteProjectAnalytics(P));

  it("finds nothing when only setup checks, test traces, sample data or old runs are there", async () => {
    await add("doctor_1", 5, [llm(ask)]);
    await add("test_trace_1", 4, [llm(ask), { type: "tool_call", tool: "get_weather" }]);
    await add("onboarding-1", 3, [llm(ask)]);
    await add("sample-1", 2, [{ ...llm(ask), environment: "sample" }]);
    await add("ancient", 8 * 86_400, [llm(ask)]);
    expect(await newestAgentRun(P, ME)).toBeNull();
  });

  it("returns the newest agent run with its steps, ahead of a later setup check", async () => {
    await add("older", 60, [llm(ask)]);
    await add("mine", 30, [llm(ask), { type: "tool", tool: "refund_issue" }, { type: "run_end" }]);
    await add("doctor_2", 5, [llm(ask)]);
    expect(await newestAgentRun(P, ME)).toEqual({ runId: "mine", name: "support", startedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/), steps: 3, modelSteps: 1, toolSteps: 1, bareCall: false, missingTools: false });
  });

  const bare = [llm(ask), { type: "run_end", metadata: { implicitRoot: true } }];

  it("prefers an agent run over a lone model call made shortly after it, but not over one made much later", async () => {
    await add("grouped", 7200, [llm(ask), { type: "tool", tool: "lookup" }]);
    await add("chat-title", 7190, bare);
    expect(await newestAgentRun(P, ME)).toMatchObject({ runId: "grouped", bareCall: false });
    await add("ungrouped-now", 10, bare);
    expect(await newestAgentRun(P, ME)).toMatchObject({ runId: "ungrouped-now", bareCall: true });
  });

  it("counts model steps, so an agent run without any can be told apart", async () => {
    await add("no-model", 20, [{ type: "tool", tool: "lookup" }, { type: "run_end" }]);
    expect(await newestAgentRun(P, ME)).toMatchObject({ steps: 2, modelSteps: 0, toolSteps: 1 });
    await add("failed-model", 10, [{ type: "error", model: "gpt-4o" }, { type: "error" }]);
    expect(await newestAgentRun(P, ME)).toMatchObject({ steps: 2, modelSteps: 1 });
  });

  it("reports a tool that ran without a step, and accepts a tool or retrieval step", async () => {
    const calls = [{ ...llm(ask), output: [{ id: "call_1" }] }, llm([...ask, { role: "tool", tool_call_id: "call_1", content: "shipped" }])];
    await add("silent-tool", 10, calls);
    expect(await newestAgentRun(P, ME)).toMatchObject({ missingTools: true, toolSteps: 0 });
    for (const [i, type] of ["tool", "retrieval"].entries()) {
      await add(`recorded-${type}`, 5 - i, [...calls, { type, tool: "lookup" }]);
      expect(await newestAgentRun(P, ME)).toMatchObject({ runId: `recorded-${type}`, missingTools: false, toolSteps: 1 });
    }
  });

  it("does not take a run of another agent in the project for the caller's own", async () => {
    await add("theirs", 5, [{ ...llm(ask), metadata: { "uncoil.source": "their-folder" } }]);
    expect(await newestAgentRun(P, ME)).toBeNull();
    expect(await newestAgentRun(P, {})).toBeNull();
    expect(await newestOtherRun(P)).toMatchObject({ name: "support" });
    await add("mine", 60, [llm(ask)]);
    expect(await newestAgentRun(P, ME)).toMatchObject({ runId: "mine" });
    expect(await newestAgentRun(P, { source: "elsewhere", name: "support" })).toMatchObject({ runId: "theirs" });
    expect(await newestAgentRun(P, { name: "billing" })).toBeNull();
  });
});
