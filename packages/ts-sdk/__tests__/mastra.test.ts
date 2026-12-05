import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UncoilClient, UncoilMastraExporter } from "../src/index";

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
