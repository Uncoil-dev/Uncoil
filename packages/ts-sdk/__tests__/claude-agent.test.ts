import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { traceAgent, UncoilClient, UncoilClaudeAgent } from "../src/index";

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

describe("Spend Guard on a Claude agent", () => {
  /** Plays the Agent SDK: runs the hooks around each tool call and obeys their answers, as the real CLI does. */
  async function run(guard: any, turns: number, options: { hooks?: boolean; input?: (i: number) => unknown; error?: string } = {}) {
    const agent = new UncoilClaudeAgent({ client: telemetry, calculateCost: () => 1 });
    const seen = { modelCalls: 0, toolsRun: 0 };
    const input = options.input ?? ((i) => ({ command: String(i) }));
    async function* query() {
      const hooks: Record<string, any> = options.hooks === false ? {} : agent.hooks();
      const hook = async (event: string, data: any = {}) => (await hooks[event]?.[0].hooks[0](data, data.tool_use_id)) ?? {};
      const success = (result: string) => ({ type: "result", subtype: "success", is_error: false, result });
      if ((await hook("UserPromptSubmit")).continue === false) return yield success("");
      for (let i = 1; i <= turns; i++) {
        seen.modelCalls++;
        // The real SDK sends one message per content block, with the same id and usage.
        yield assistant(`msg_${i}`, "part one ");
        yield assistant(`msg_${i}`, "part two");
        const id = { tool_use_id: `tool_${i}` };
        let answer = await hook("PreToolUse", { ...id, tool_name: "Bash", tool_input: input(i) });
        if (answer.hookSpecificOutput?.permissionDecision !== "deny") {
          seen.toolsRun++;
          const after = await (options.error ? hook("PostToolUseFailure", { ...id, error: options.error }) : hook("PostToolUse", { ...id, tool_response: "ok" }));
          if (answer.continue !== false) answer = after;
        }
        yield { type: "user", parent_tool_use_id: null, message: { content: [] } };
        if (answer.continue === false) return yield success("");
      }
      seen.modelCalls++;
      yield assistant("msg_last", "the answer");
      yield success("the answer");
    }
    const traced = traceAgent(async () => {
      let result: string | undefined;
      for await (const m of agent.watch<any>(query(), "go")) if (m.type === "result") result = m.result;
      return result;
    }, { apiKey: "uncoil_sk_live_eu_abcdefghijklmnop", guard });
    const outcome = await traced().then((answer) => ({ answer, stop: undefined }), (stop) => ({ answer: undefined, stop }));
    return { ...outcome, ...seen, root: records.find((r) => r.input === "go") };
  }
  beforeEach(() => { vi.stubGlobal("fetch", vi.fn(async () => new Response("{}"))); vi.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it.each([
    [{ maxCostUsd: 3 }, "max_cost_usd", 3, 2],
    [{ maxSteps: 3 }, "max_steps", 2, 1],
    [{ maxSteps: 4 }, "max_steps", 2, 2],
  ])("stops the agent before its next call: %o", async (guard, reason, modelCalls, toolsRun) => {
    const outcome = await run(guard, 5);
    expect(outcome.stop).toMatchObject({ name: "GuardStopError", reason });
    expect(outcome).toMatchObject({ modelCalls, toolsRun, root: { spanType: "error", errorType: "GuardStopError" } });
  });

  it("keeps the answer of a run that ends exactly at its limit, with one step per turn", async () => {
    expect((await run({ maxSteps: 3, maxCostUsd: 2 }, 1)).answer).toBe("the answer");
    expect(records.filter((r) => r.spanType === "llm_call").map((r) => r.output)).toEqual(["part one part two", "the answer"]);
  });

  it("keeps the answer and warns when the hooks were not passed", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await run({ maxSteps: 2 }, 5, { hooks: false })).answer).toBe("the answer");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("hooks: uncoil.hooks()"));
  });

  it("stops real loops, not polling or commands that only share an exit code", async () => {
    const input = () => ({ command: "status" });
    expect((await run({}, 8, { input })).answer).toBe("the answer");
    expect((await run({}, 14, { input })).stop?.reason).toBe("repeated_action");
    expect((await run({}, 5, { error: "Exit code 1" })).answer).toBe("the answer");
    expect((await run({}, 5, { error: "Exit code 1\ndisk full" })).stop?.reason).toBe("repeated_error");
  });

  it("uses the final token counts of partial messages", async () => {
    const agent = new UncoilClaudeAgent({ client: telemetry });
    const event = (event: any) => ({ type: "stream_event", parent_tool_use_id: null, event });
    const guarded = traceAgent(() => drain(agent.watch(stream([
      event({ type: "message_start", message: { id: "m1" } }), assistant("m1", "a"), assistant("m1", "b"),
      event({ type: "message_delta", usage: { output_tokens: 50 } }), { type: "user", parent_tool_use_id: null },
    ]))), { apiKey: "uncoil_sk_live_eu_abcdefghijklmnop", guard: { maxTokens: 60, onStop: (receipt) => { spent = receipt.spent; } } });
    let spent: any;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await guarded().catch(() => {});
    expect(spent).toMatchObject({ steps: 1, tokens: 60 });
  });
});
