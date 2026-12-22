import { beforeEach, describe, expect, it, vi } from "vitest";
import { UncoilClient, UncoilClaudeAgent } from "../src/index";

const records: any[] = [];
const telemetry = new UncoilClient({ apiKey: "test-key" });
telemetry.ingest = vi.fn(async (data: any) => {
  records.push({ ...data });
});
beforeEach(() => records.splice(0));

// Shapes follow @anthropic-ai/claude-agent-sdk: SDKAssistantMessage, SDKResultMessage and the tool hook inputs.
const assistant = (id: string, text: string, extra: any = {}) => ({
  type: "assistant", parent_tool_use_id: null,
  message: { id, model: "claude-sonnet", content: [{ type: "text", text }, { type: "tool_use", id: "x", name: "Read", input: {} }], usage: { input_tokens: 10, output_tokens: 4 }, stop_reason: "end_turn" },
  ...extra,
});
async function* stream(items: any[], fail?: Error) {
  for (const item of items) yield item;
  if (fail) throw fail;
}
const drain = async (iterable: AsyncIterable<any>) => { for await (const _ of iterable); };

describe("UncoilClaudeAgent", () => {
  it("counts cached tokens in a turn's input", async () => {
    const turn = assistant("msg_1", "hi");
    turn.message.usage = { input_tokens: 8, output_tokens: 5, cache_read_input_tokens: 4, cache_creation_input_tokens: 3 };
    await drain(new UncoilClaudeAgent({ client: telemetry }).watch(stream([turn]), "go"));
    expect(records.find((r) => r.spanId === "msg_1")).toMatchObject({ inputTokens: 15, outputTokens: 5 });
  });

  // Two model calls; the first arrives as a text message and a tool_use message with the same id and usage.
  const twoBlockRun = () => {
    const usage = { input_tokens: 8, output_tokens: 5, cache_read_input_tokens: 4, cache_creation_input_tokens: 3 };
    const items: any[] = [assistant("msg_1", "reading"), assistant("msg_1", ""), assistant("msg_2", "done")];
    items[0].message.content.pop();
    items[1].message.content.shift();
    items[2].message.content.pop();
    for (const item of items) item.message.usage = usage;
    return items;
  };

  it("marks the run's total as including its model calls", async () => {
    const agent = new UncoilClaudeAgent({ client: telemetry });
    await drain(agent.watch(stream([...twoBlockRun(), { type: "result", subtype: "success", result: "ok", total_cost_usd: 0.02 }])));
    const calls = records.filter((r) => r.spanType === "llm_call");
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ spanId: "msg_1", output: "reading", inputTokens: 15, metadata: { costInRunTotal: true } });
    expect(calls[1]).toMatchObject({ spanId: "msg_2", output: "done", inputTokens: 15, metadata: { costInRunTotal: true } });
    // Ingest prices these from their tokens and takes that off the total.
    for (const call of calls) expect(call.costUsd).toBeUndefined();
    expect(records.at(-1)).toMatchObject({ spanType: "run_end", costUsd: 0.02, metadata: { costIncludesSteps: true, reportedCostUsd: 0.02 } });
  });

  it("sends a model call while the run is still going, and claims no total when there is none", async () => {
    const sent: number[] = [];
    const last = assistant("msg_3", "last");
    last.message.content.pop();
    for await (const _ of new UncoilClaudeAgent({ client: telemetry }).watch(stream([...twoBlockRun(), last]))) sent.push(records.filter((r) => r.spanType === "llm_call").length);
    // A call can span several messages, so it goes out when it calls a tool or the next call starts.
    expect(sent).toEqual([0, 1, 1, 2]);
    expect(records.filter((r) => r.spanType === "llm_call")).toHaveLength(3);
    expect(records.at(-1).metadata).not.toHaveProperty("costIncludesSteps");
  });

  it("records tool hooks, assistant turns and the result's total cost as one run", async () => {
    const agent = new UncoilClaudeAgent({ client: telemetry });
    const hooks = agent.hooks();
    // The Agent SDK runs tool hooks while the message stream is being read.
    async function* messages() {
      await hooks.PreToolUse[0].hooks[0]({ tool_name: "Read", tool_input: { path: "a.ts" }, tool_use_id: "toolu_1" }, "toolu_1");
      await hooks.PostToolUse[0].hooks[0]({ tool_response: "contents", tool_use_id: "toolu_1" }, "toolu_1");
      yield* stream([
        assistant("msg_1", "reading"),
        assistant("msg_sub", "subagent", { parent_tool_use_id: "toolu_1" }),
        { type: "result", subtype: "success", is_error: false, result: "done", total_cost_usd: 0.02, num_turns: 2, session_id: "s1" },
      ]);
    }
    const watched = agent.watch(messages(), "fix it");
    await drain(watched);

    expect(new Set(records.map((r) => r.runId))).toEqual(new Set([agent.runId]));
    const tool = records.find((r) => r.spanId === "toolu_1");
    expect(tool).toMatchObject({ spanType: "tool_call", toolName: "Read", input: { path: "a.ts" }, output: "contents" });
    const turn = records.find((r) => r.spanId === "msg_1");
    expect(turn).toMatchObject({ spanType: "llm_call", modelId: "claude-sonnet", inputTokens: 10, outputTokens: 4, output: "reading", metadata: { finishReason: "end_turn" } });
    expect(records.find((r) => r.spanId === "msg_sub")).toBeUndefined();
    const root = records.find((r) => r.parentSpanId === undefined);
    expect(root).toMatchObject({ spanType: "run_end", input: "fix it", output: "done", costUsd: 0.02, metadata: { numTurns: 2, sessionId: "s1", costKnown: true } });
    expect(turn.parentSpanId).toBe(root.spanId);
  });

  it("marks interrupted tools cancelled, failed tools errored and error results as run errors", async () => {
    const agent = new UncoilClaudeAgent({ client: telemetry });
    const hooks = agent.hooks();
    const fail = hooks.PostToolUseFailure[0].hooks[0];
    async function* messages() {
      const pre = hooks.PreToolUse[0].hooks[0];
      await pre({ tool_name: "Bash", tool_input: {}, tool_use_id: "t1" }, "t1");
      await pre({ tool_name: "Bash", tool_input: {}, tool_use_id: "t2" }, "t2");
      await fail({ error: "stopped", is_interrupt: true, tool_use_id: "t1" }, "t1");
      await fail({ error: "exit 1", tool_use_id: "t2" }, "t2");
      yield { type: "result", subtype: "error_max_turns", is_error: true, errors: ["too many turns"], num_turns: 9 };
    }
    await drain(agent.watch(messages()));
    expect(records.find((r) => r.spanId === "t1")).toMatchObject({ errorType: "AbortError" });
    expect(records.find((r) => r.spanId === "t2")).toMatchObject({ errorMessage: "exit 1" });
    expect(records.find((r) => r.spanType === "error" && r.parentSpanId === undefined)).toMatchObject({ errorMessage: "too many turns" });
  });

  it("ends the run with the stream's error and passes it on", async () => {
    const agent = new UncoilClaudeAgent({ client: telemetry });
    await expect(drain(agent.watch(stream([assistant("m", "hi")], new Error("network down"))))).rejects.toThrow("network down");
    expect(records.find((r) => r.parentSpanId === undefined)).toMatchObject({ spanType: "error", errorMessage: "network down" });
  });
});
