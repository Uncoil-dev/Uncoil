import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { UncoilClient, llmCall, toolCall, decision, flush } from "../src/index";

// The helpers use the shared default client, which reads its key from the environment on first use.
beforeEach(() => { vi.stubEnv("UNCOIL_API_KEY", "uncoil_sk_live_eu_test"); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

function recordFetch() {
  const sent: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return new Response("{}"); });
  return sent;
}

const fields = {
  runId: "run-1",
  spanId: "span-1",
  modelId: "claude",
  toolName: "search",
  input: "question",
  output: "answer",
  latencyMs: 42,
  costUsd: 0.25,
  inputTokens: 10,
  outputTokens: 3,
  metadata: { source: "test" },
};

describe("span helpers", () => {
  it.each([
    ["llmCall", llmCall, "llm_call"],
    ["toolCall", toolCall, "tool_call"],
    ["decision", decision, "decision"],
  ] as const)("%s sends one span of type %s with the given fields", async (_name, helper, spanType) => {
    const sent = recordFetch();
    await helper(fields);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ ...fields, spanType });
  });

  it.each([
    [{}, "run_end"],
    [{ errorType: "Timeout", errorMessage: "too slow" }, "error"],
  ])("gives a call outside a run its own closed run (%o)", async (failure, ending) => {
    const sent = recordFetch();
    const { runId: _run, spanId: _span, ...finished } = fields;
    await llmCall({ ...finished, ...failure });
    await toolCall(finished);
    await flush();
    const [llm, llmRoot, tool, toolRoot] = sent;
    expect(sent).toHaveLength(4);
    expect(llm.runId).toBe(llmRoot.runId);
    expect(tool.runId).toBe(toolRoot.runId);
    expect(llm.runId).not.toBe(tool.runId);
    expect(llm).toMatchObject({ spanType: "llm_call", parentSpanId: llmRoot.spanId, costUsd: 0.25 });
    expect(llmRoot).toMatchObject({ spanType: ending, toolName: "search", costUsd: 0, inputTokens: 0, outputTokens: 0 });
    expect(llmRoot).not.toHaveProperty("parentSpanId");
  });

  it("never puts two steps sent by hand outside a run into the same run", async () => {
    const sent = recordFetch();
    const client = new UncoilClient({ apiKey: "test-key" });
    await client.ingest({ spanType: "llm_call", spanId: "s1", modelId: "m", promptVersionId: "p1", costUsd: 0.5 });
    await client.ingest({ spanType: "run_end", toolName: "job" });
    await client.ingest({ spanType: "llm_call", spanId: "s2", isStreamChunk: true, streamSequence: 0 });
    await client.ingest({ spanType: "llm_call", spanId: "s2", isStreamChunk: true, streamSequence: 1, streamFinal: true });
    const [llm, llmRoot, job, ...pieces] = sent;
    expect(llm).toMatchObject({ spanId: "s1", parentSpanId: llmRoot.spanId, promptVersionId: "p1" });
    expect(llmRoot).toMatchObject({ runId: llm.runId, spanType: "run_end", costUsd: 0 });
    expect(llmRoot).not.toHaveProperty("promptVersionId");
    expect(pieces.map((piece) => [piece.runId, piece.spanType])).toEqual([["s2", "llm_call"], ["s2", "llm_call"], ["s2", "run_end"]]);
    expect(pieces.slice(0, 2).map((piece) => piece.parentSpanId)).toEqual([pieces[2].spanId, pieces[2].spanId]);
    expect(pieces[2]).not.toHaveProperty("isStreamChunk");
    expect(new Set([llm.runId, job.runId, "s2", "unknown"]).size).toBe(4);
  });

  it("flush waits 10 seconds by default, then reports false while a send is still pending", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("fetch", () => new Promise(() => {}));
      void llmCall(fields);
      let result: boolean | undefined;
      void flush().then((value) => { result = value; });
      await vi.advanceTimersByTimeAsync(9_999);
      expect(result).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(result).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
