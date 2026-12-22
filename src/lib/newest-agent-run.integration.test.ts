// @vitest-environment node
// Runs the setup check's query against a real ClickHouse. Skipped unless CLICKHOUSE_URL is set:
//   CLICKHOUSE_URL=http://127.0.0.1:8123 npx vitest run src/lib/newest-agent-run.integration.test.ts
import { beforeEach, describe, expect, it } from "vitest";
import { ingestSpan, newestAgentRun, tinybirdRows } from "./tinybird";

const P = "proj_newest_run_test";
const NOW = Date.now();
type Step = { type: string; tool?: string; input?: unknown; metadata?: Record<string, unknown>; environment?: string };

/** Stores one run whose steps start 1 ms apart, `secondsAgo` before now. */
async function add(runId: string, secondsAgo: number, steps: Step[]) {
  for (const [i, step] of steps.entries()) {
    await ingestSpan({
      spanId: `${runId}-${i}`, runId, projectId: P, spanType: step.type, input: JSON.stringify(step.input ?? ""), output: "", attachments: "[]", latencyMs: 1, costUsd: 0,
      modelId: "", toolName: step.tool ?? "", parentSpanId: "", metadata: step.metadata ?? {}, sessionId: "", endUserId: "", environment: step.environment ?? "", release: "", tags: [], traceName: "support",
      inputTokens: 0, outputTokens: 0, ttftMs: 0, retryCount: 0, errorType: "", errorMessage: "", isStreamChunk: false, streamSequence: 0, streamFinal: true, payloadFormat: "json", stackTrace: "", timedOut: false, timeoutMs: 0,
      createdAt: new Date(NOW - secondsAgo * 1000 + i).toISOString(),
    } as Parameters<typeof ingestSpan>[0]);
  }
}
const ask = [{ role: "user", content: "refund" }];
const llm = (input: unknown): Step => ({ type: "llm_call", input });

describe.skipIf(!process.env.CLICKHOUSE_URL)("newestAgentRun against ClickHouse", () => {
  beforeEach(async () => {
    await tinybirdRows(`SELECT 1 AS ready`);
    const url = `${process.env.CLICKHOUSE_URL}/?database=${process.env.CLICKHOUSE_DATABASE ?? "tracify"}`;
    await fetch(url, { method: "POST", body: `ALTER TABLE spans DELETE WHERE projectId = '${P}' SETTINGS mutations_sync = 2` });
  });

  it("finds nothing when only setup checks, test traces, sample data or old runs are there", async () => {
    await add("doctor_1", 5, [llm(ask)]);
    await add("test_trace_1", 4, [llm(ask), { type: "tool_call", tool: "get_weather" }]);
    await add("onboarding-1", 3, [llm(ask)]);
    await add("sample-1", 2, [{ ...llm(ask), environment: "sample" }]);
    await add("ancient", 8 * 86_400, [llm(ask)]);
    expect(await newestAgentRun(P)).toBeNull();
  });

  it("returns the newest agent run with its steps, ahead of a later setup check", async () => {
    await add("older", 60, [llm(ask)]);
    await add("mine", 30, [llm(ask), { type: "tool", tool: "refund_issue" }, { type: "run_end" }]);
    await add("doctor_2", 5, [llm(ask)]);
    expect(await newestAgentRun(P)).toEqual({ runId: "mine", name: "support", startedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/), steps: 3, toolSteps: 1, bareCall: false, missingTools: false });
  });

  it("marks a model call that got its own run, also when the agent run started in the same second", async () => {
    await add("grouped", 10, [llm(ask)]);
    await add("bare", 9.99, [llm(ask), { type: "run_end", metadata: { implicitRoot: true } }]);
    expect(await newestAgentRun(P)).toMatchObject({ runId: "bare", bareCall: true });
  });

  it.each([
    ["OpenAI chat", [...ask, { role: "tool", content: "shipped" }]],
    ["OpenAI Responses", [...ask, { type: "function_call_output", output: "shipped" }]],
    ["Anthropic", [...ask, { role: "user", content: [{ type: "tool_result", content: "shipped" }] }]],
  ])("sees that a tool ran without being recorded (%s)", async (_name, after) => {
    await add("silent-tool", 10, [llm(ask), llm(after)]);
    expect(await newestAgentRun(P)).toMatchObject({ missingTools: true, toolSteps: 0 });
    await add("recorded-tool", 5, [llm(ask), { type: "tool", tool: "lookup" }, llm(after)]);
    expect(await newestAgentRun(P)).toMatchObject({ missingTools: false, toolSteps: 1 });
    // A follow-up question whose history holds an earlier tool result did not run a tool itself.
    await add("follow-up", 2, [llm(after)]);
    expect(await newestAgentRun(P)).toMatchObject({ runId: "follow-up", missingTools: false });
  });
});
