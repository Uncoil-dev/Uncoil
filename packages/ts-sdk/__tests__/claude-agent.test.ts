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
const allText = new UncoilClient({ apiKey: "test-key", captureAllText: true });
allText.ingest = telemetry.ingest;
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

  it("does not add what the app's own cost function says about a model call to the run total", async () => {
    const agent = new UncoilClaudeAgent({ client: telemetry, calculateCost: () => 0.01 });
    await drain(agent.watch(stream([...twoBlockRun(), { type: "result", subtype: "success", result: "ok", total_cost_usd: 0.02 }])));
    const calls = records.filter((r) => r.spanType === "llm_call");
    expect(calls.map((call) => [call.costUsd, call.metadata.turnCostUsd])).toEqual([[0, 0.01], [0, 0.01]]);
  });

  it("marks the run's total as including its model calls", async () => {
    const agent = new UncoilClaudeAgent({ client: telemetry });
    await drain(agent.watch(stream([...twoBlockRun(), { type: "result", subtype: "success", result: "ok", total_cost_usd: 0.02 }])));
    const calls = records.filter((r) => r.spanType === "llm_call");
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ spanId: "msg_1", output: "reading", inputTokens: 15, metadata: { costInRunTotal: true } });
    expect(calls[1]).toMatchObject({ spanId: "msg_2", output: "done", inputTokens: 15, metadata: { costInRunTotal: true } });
    // A known zero, so a server that does not know the mark counts only the total. Others price the calls from their tokens.
    for (const call of calls) expect(call).toMatchObject({ costUsd: 0, metadata: { costKnown: true } });
    for (const call of calls) expect(call.metadata).not.toHaveProperty("turnCostUsd");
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

  it("does not report a subagent's turn as unfinished, because it is never sent", async () => {
    vi.useFakeTimers();
    try {
      const watched = new UncoilClaudeAgent({ client: telemetry }).watch(stream([assistant("msg_sub", "subagent", { parent_tool_use_id: "toolu_1" })]));
      await watched.next();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(records.map((r) => r.spanId)).not.toContain("msg_sub:unfinished");
      await drain(watched);
    } finally { vi.useRealTimers(); }
  });

  it("starts a model turn when Claude began it, before the tool it asked for", async () => {
    vi.useFakeTimers();
    try {
      const agent = new UncoilClaudeAgent({ client: telemetry });
      const hooks = agent.hooks();
      const asks = (id: string, content: any[]) => ({ type: "assistant", parent_tool_use_id: null, message: { id, model: "claude-sonnet", content, usage: { input_tokens: 1, output_tokens: 1 } } });
      async function* messages() {
        vi.advanceTimersByTime(500);
        yield { type: "system", subtype: "init" };
        vi.advanceTimersByTime(100);
        // The hook of a tool can come in before the message that asked for it.
        await hooks.PreToolUse[0].hooks[0]({ tool_name: "Read", tool_input: {}, tool_use_id: "toolu_1" }, "toolu_1");
        yield asks("msg_1", [{ type: "tool_use", id: "toolu_1", name: "Read", input: {} }]);
        vi.advanceTimersByTime(30);
        await hooks.PostToolUse[0].hooks[0]({ tool_response: "text", tool_use_id: "toolu_1" }, "toolu_1");
        vi.advanceTimersByTime(200);
        yield asks("msg_2", [{ type: "text", text: "done" }]);
        yield { type: "result", subtype: "success", result: "done" };
      }
      await drain(agent.watch(messages(), "go"));
      const steps = ["msg_1", "toolu_1", "msg_2"].map((id) => records.find((r) => r.spanId === id));
      expect(steps.map((step) => step.latencyMs)).toEqual([100, 30, 200]);
      const [first, tool, second] = steps.map((step) => Date.parse(step.createdAt));
      expect([tool - first, second - tool]).toEqual([100, 30]);
    } finally { vi.useRealTimers(); }
  });

  it("never records a negative duration when the app reads a turn after its tools have run", async () => {
    vi.useFakeTimers();
    try {
      const agent = new UncoilClaudeAgent({ client: telemetry });
      const hooks = agent.hooks();
      const [text, call] = twoBlockRun();
      async function* messages() {
        await hooks.PreToolUse[0].hooks[0]({ tool_name: "Read", tool_input: {}, tool_use_id: "x" }, "x");
        vi.advanceTimersByTime(30);
        await hooks.PostToolUse[0].hooks[0]({ tool_response: "text", tool_use_id: "x" }, "x");
        yield text;
        yield call;
      }
      await drain(agent.watch(messages(), "go"));
      expect(records.find((r) => r.spanId === "msg_1").latencyMs).toBe(0);
    } finally { vi.useRealTimers(); }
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

  // The Agent SDK reports a failed API call as subtype "success" with is_error set, and the reason in the result text.
  it.each([
    [{ client: allText }, { subtype: "success", result: "There's an issue with the selected model" }, "There's an issue with the selected model"],
    [{}, { subtype: "success", result: "There's an issue with the selected model" }, "Claude API error"],
    [{}, { subtype: "success" }, "Claude API error"],
    [{ captureOutput: false }, { subtype: "success", result: "There's an issue with the selected model" }, "Claude API error"],
    [{}, { subtype: "error_max_turns" }, "error_max_turns"],
  ])("names the cause of a failed API call (case %#)", async (options, fields, errorMessage) => {
    await drain(new UncoilClaudeAgent({ client: telemetry, ...options }).watch(stream([{ type: "result", is_error: true, num_turns: 1, ...fields }])));
    expect(records.at(-1)).toMatchObject({ spanType: "error", errorMessage });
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
        // The real SDK sends one message per content block, with the same id and usage. Text comes before tool calls.
        const text = assistant(`msg_${i}`, "part one ");
        text.message.content.pop();
        yield text;
        yield assistant(`msg_${i}`, "part two");
        const id = { tool_use_id: `tool_${i}` };
        let answer = await hook("PreToolUse", { ...id, tool_name: "Bash", tool_input: input(i) });
        if (answer.hookSpecificOutput?.permissionDecision !== "deny") {
          seen.toolsRun++;
          // The CLI ignores the answer to PostToolUseFailure.
          if (options.error) await hook("PostToolUseFailure", { ...id, error: options.error });
          else answer = await hook("PostToolUse", { ...id, tool_response: "ok" });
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
    expect((await run({ loop: { maxToolRepeats: 10 } }, 14, { input })).stop?.reason).toBe("repeated_action");
    expect((await run({}, 5, { error: "File does not exist." })).answer).toBe("the answer");
    expect((await run({}, 5, { input, error: "File does not exist." })).stop?.reason).toBe("repeated_error");
  });

  it("stops at the next tool call when a limit is reached at a failed tool", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const outcome = await run({ maxSteps: 2 }, 5, { error: "disk full" });
    expect(outcome).toMatchObject({ stop: { reason: "max_steps" }, modelCalls: 2, toolsRun: 1, root: { errorType: "GuardStopError" } });
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining("hooks"));
  });

  it("ends as stopped when one agent was refused, even if another one finished", async () => {
    const ask = async (name: string, wait: number) => {
      const agent = new UncoilClaudeAgent({ client: telemetry });
      const hooks = agent.hooks();
      async function* query() {
        const refused = (await hooks.UserPromptSubmit[0].hooks[0]({})).continue === false;
        if (!refused) { await new Promise((resolve) => setTimeout(resolve, wait)); yield assistant(name, "answer"); }
        yield { type: "result", subtype: "success", is_error: false, result: refused ? "" : "answer" };
      }
      await drain(agent.watch(query(), name));
    };
    const guarded = traceAgent(async () => { await ask("first", 60); await ask("second", 0); }, { apiKey: "uncoil_sk_live_eu_abcdefghijklmnop", guard: { maxDurationMs: 30 } });
    await expect(guarded()).rejects.toMatchObject({ name: "GuardStopError", reason: "max_duration_ms" });
    expect(Object.fromEntries(records.filter((r) => ["first", "second"].includes(r.input)).map((r) => [r.input, r.spanType]))).toEqual({ first: "run_end", second: "error" });
  });

  it("sends a partial turn at its end, and only counts a subagent's turn", async () => {
    const agent = new UncoilClaudeAgent({ client: telemetry });
    const event = (event: any) => ({ type: "stream_event", parent_tool_use_id: null, event });
    const first = assistant("m1", "a");
    (first.message.usage as any).cache_read_input_tokens = 6;
    const sent: number[] = [];
    let spent: any;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await traceAgent(async () => {
      for await (const _ of agent.watch(stream([
        event({ type: "message_start", message: { id: "m1" } }), first, event({ type: "message_delta", usage: { output_tokens: 50 } }), event({ type: "message_stop" }),
        assistant("sub", "s", { parent_tool_use_id: "x" }), { type: "user", parent_tool_use_id: null },
      ]))) sent.push(records.filter((r) => r.spanType === "llm_call").length);
    }, { apiKey: "uncoil_sk_live_eu_abcdefghijklmnop", guard: { maxTokens: 80, onStop: (receipt) => { spent = receipt.spent; } } })().catch(() => {});
    expect(sent).toEqual([0, 0, 0, 1, 1, 1]);
    expect(records.find((r) => r.spanId === "m1")).toMatchObject({ inputTokens: 16, outputTokens: 50, metadata: { costInRunTotal: true } });
    expect(records.find((r) => r.spanId === "sub")).toBeUndefined();
    expect(spent).toMatchObject({ steps: 2, tokens: 80 });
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
