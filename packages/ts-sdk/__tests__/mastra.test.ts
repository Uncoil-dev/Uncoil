import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentGuard, mastraGuard, traceAgent, UncoilClient, UncoilMastraExporter } from "../src/index";

const KEY = "uncoil_sk_live_eu_abcdefghijklmnop";
type Sent = Record<string, any>;
let sent: Sent[] = [];

beforeEach(() => {
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response("{}", { status: 200 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

const flush = () => new Promise((resolve) => setTimeout(resolve, 5));
const exporter = (options = {}) => new UncoilMastraExporter({ client: new UncoilClient({ apiKey: KEY }), ...options });
const span = (id: string, type: string, extra: Record<string, unknown> = {}) => ({
  id, type, name: `${type}-name`, traceId: "trace1", isRootSpan: false, ...extra,
});
const started = (s: object) => ({ type: "span_started", exportedSpan: s });
const ended = (s: object) => ({ type: "span_ended", exportedSpan: s });

describe("UncoilMastraExporter", () => {
  it("turns an agent run into one run with the model call and tool call nested under it", async () => {
    const e = exporter();
    const agent = span("a1", "agent_run", { isRootSpan: true, input: "hi" });
    const gen = span("g1", "model_generation", { parentSpanId: "a1", model: "gpt-test" });
    // Internal spans are skipped and their children attach to the nearest exported ancestor.
    const step = span("s1", "model_step", { parentSpanId: "g1" });
    const tool = span("t1", "tool_call", { parentSpanId: "s1", input: { q: 1 } });
    for (const s of [agent, gen, step, tool]) await e.exportTracingEvent(started(s));
    await e.exportTracingEvent(ended({ ...tool, output: "found" }));
    await e.exportTracingEvent(ended(step));
    await e.exportTracingEvent(ended({
      ...gen,
      output: "done",
      attributes: { usage: { inputTokens: 5, outputTokens: 3 } },
    }));
    await e.exportTracingEvent(ended({ ...agent, output: "bye" }));
    await flush();

    expect(sent).toHaveLength(3);
    const byId = (id: string) => sent.find((s) => s.spanId === id)!;
    expect(new Set(sent.map((s) => s.runId))).toEqual(new Set(["trace1"]));
    expect(byId("t1")).toMatchObject({ spanType: "tool_call", parentSpanId: "g1", output: "found" });
    expect(byId("g1")).toMatchObject({ spanType: "llm_call", parentSpanId: "a1", modelId: "gpt-test", inputTokens: 5, outputTokens: 3 });
    expect(byId("a1")).toMatchObject({ spanType: "run_end", output: "bye" });
  });

  it("records a failed tool span as an error", async () => {
    const e = exporter();
    const tool = span("t1", "tool_call", { isRootSpan: true });
    await e.exportTracingEvent(started(tool));
    await e.exportTracingEvent(ended({ ...tool, errorInfo: { id: "TOOL_FAILED", message: "boom" } }));
    await flush();
    expect(sent[0]).toMatchObject({ spanType: "error", errorType: "TOOL_FAILED", errorMessage: "boom" });
  });

  it("honors captureInput and ignores unrelated events", async () => {
    const e = exporter({ captureInput: false });
    const agent = span("a1", "agent_run", { isRootSpan: true, input: "secret" });
    await e.exportTracingEvent(started(agent));
    await e.exportTracingEvent({ type: "span_updated", exportedSpan: agent });
    await e.exportTracingEvent(ended(agent));
    await flush();
    expect(sent).toHaveLength(1);
    expect(sent[0].input).toBe("[not captured]");
  });
});

describe("Spend Guard on a Mastra agent", () => {
  /** Plays Mastra: one generation span around every model call, hooks before a tool, an abort before a model call. */
  async function run(guard: any, turns: number, options: { helper?: boolean; onTool?: () => void } = {}) {
    const e = exporter({ calculateCost: () => 1 });
    const seen = { modelCalls: 0, toolsRun: 0 };
    const usage = { inputTokens: 5, outputTokens: 5 };
    const traced = traceAgent(async () => {
      const { abortSignal, hooks } = options.helper === false ? {} as ReturnType<typeof mastraGuard> : mastraGuard();
      const agent = span("a1", "agent_run");
      const gen = span("g1", "model_generation", { parentSpanId: "a1" });
      await e.exportTracingEvent(started(agent));
      await e.exportTracingEvent(started(gen));
      let text = "";
      for (let i = 1; i <= turns + 1; i++) {
        const step = span(`s${i}`, "model_step", { parentSpanId: "g1" });
        await e.exportTracingEvent(started(step));
        if (abortSignal?.aborted) { await e.exportTracingEvent(ended(step)); break; }
        seen.modelCalls++;
        const input = { row: i };
        if (i > turns) text = "the answer";
        else if (hooks?.beforeToolCall({ toolName: "save", input })?.proceed !== false) {
          const tool = span(`t${i}`, "tool_call", { parentSpanId: `s${i}`, name: "tool: 'save'", input });
          await e.exportTracingEvent(started(tool));
          seen.toolsRun++;
          options.onTool?.();
          await e.exportTracingEvent(ended({ ...tool, output: "ok" }));
        }
        await e.exportTracingEvent(ended({ ...step, attributes: { usage } }));
      }
      const finishReason = text ? "stop" : "aborted";
      await e.exportTracingEvent(ended({ ...gen, attributes: { finishReason, usage: { inputTokens: 5 * seen.modelCalls, outputTokens: 5 * seen.modelCalls } } }));
      await e.exportTracingEvent(ended(agent));
      return text;
    }, { apiKey: KEY, guard });
    const outcome = await traced().then((answer) => ({ answer, stop: undefined }), (stop) => ({ answer: undefined, stop }));
    return { ...outcome, ...seen };
  }
  beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  it.each([
    [{ maxCostUsd: 3 }, "max_cost_usd", 3, 3],
    [{ maxSteps: 3 }, "max_steps", 2, 1],
    [{ maxSteps: 4 }, "max_steps", 2, 2],
  ])("stops the agent before its next call with mastraGuard: %o", async (guard, reason, modelCalls, toolsRun) => {
    const outcome = await run(guard, 5);
    expect(outcome.stop).toMatchObject({ name: "GuardStopError", reason });
    expect(outcome).toMatchObject({ modelCalls, toolsRun });
  });

  it("keeps the answer and warns when the agent has no mastraGuard", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await run({ maxCostUsd: 3 }, 5, { helper: false })).answer).toBe("the answer");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("defaultOptions: mastraGuard"));
  });

  it("keeps the answer of a run that ends exactly at its limit", async () => {
    expect(await run({ maxCostUsd: 2, maxSteps: 3 }, 1)).toMatchObject({ answer: "the answer", modelCalls: 2 });
  });

  it("still ends a killed run as stopped", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await run({}, 2, { helper: false, onTool: () => currentGuard()?.kill("off") })).stop?.reason).toBe("killed");
  });
});
