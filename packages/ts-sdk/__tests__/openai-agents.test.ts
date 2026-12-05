import { beforeEach, describe, expect, it, vi } from "vitest";
import { UncoilClient, UncoilTracingProcessor } from "../src/index";

const records: any[] = [];
const telemetry = new UncoilClient({ apiKey: "test-key" });
telemetry.ingest = vi.fn(async (data: any) => {
  records.push({ ...data });
});
beforeEach(() => records.splice(0));

// Shapes follow the TracingProcessor contract of @openai/agents-core: Trace {traceId, name}, Span {spanId, traceId, parentId, spanData, error}.
const span = (spanId: string, parentId: string | null, spanData: any, error: any = null) => ({ spanId, traceId: "trace_1", parentId, spanData, error });

describe("UncoilTracingProcessor", () => {
  it("turns one Agents trace into one run with agent, model, tool and handoff steps", async () => {
    const p = new UncoilTracingProcessor({ client: telemetry });
    await p.onTraceStart({ traceId: "trace_1", name: "support" });
    const agent = span("a1", null, { type: "agent", name: "triage", tools: ["lookup"], handoffs: ["billing"] });
    await p.onSpanStart(agent);
    const turn = span("t1", "a1", { type: "turn", turn: 1, agent_name: "triage" });
    await p.onSpanStart(turn);
    const model = span("m1", "t1", { type: "response", _input: "refund?", _response: { model: "m-1", usage: { input_tokens: 9, output_tokens: 3 }, output: [{ text: "ok" }] } });
    await p.onSpanStart(model);
    await p.onSpanEnd(model);
    const tool = span("f1", "a1", { type: "function", name: "lookup", input: '{"id":7}', output: "found" });
    await p.onSpanStart(tool);
    await p.onSpanEnd(tool);
    await p.onSpanEnd(turn);
    const handoff = span("h1", "a1", { type: "handoff", from_agent: "triage", to_agent: "billing" });
    await p.onSpanStart(handoff);
    await p.onSpanEnd(handoff);
    await p.onSpanEnd(agent);
    await p.onTraceEnd({ traceId: "trace_1", name: "support" });

    expect(new Set(records.map((r) => r.runId))).toEqual(new Set(["trace_1"]));
    const by = (id: string) => records.find((r) => r.spanId === id);
    expect(by("trace_1")).toMatchObject({ spanType: "run_end", toolName: "support" });
    expect(by("a1")).toMatchObject({ spanType: "agent", parentSpanId: "trace_1", metadata: { tools: ["lookup"], handoffs: ["billing"] } });
    expect(by("m1")).toMatchObject({ spanType: "llm_call", parentSpanId: "a1", modelId: "m-1", inputTokens: 9, outputTokens: 3, input: "refund?" });
    expect(by("f1")).toMatchObject({ spanType: "tool_call", toolName: "lookup", input: '{"id":7}', output: "found" });
    expect(by("h1")).toMatchObject({ toolName: "handoff: triage -> billing" });
    expect(by("t1")).toBeUndefined();
    expect(JSON.stringify(by("trace_1"))).not.toContain("undefined");
  });

  it("records a failed span's error and still ends the run", async () => {
    const p = new UncoilTracingProcessor({ client: telemetry, captureInput: false });
    await p.onTraceStart({ traceId: "trace_1", name: "flow" });
    const tool = span("f1", null, { type: "function", name: "charge", input: "{}", output: "" }, { message: "card declined" });
    await p.onSpanStart(tool);
    await p.onSpanEnd(tool);
    await p.onTraceEnd({ traceId: "trace_1", name: "flow" });
    expect(records.find((r) => r.spanId === "f1")).toMatchObject({ errorMessage: "card declined", input: "[not captured]", parentSpanId: "trace_1" });
    expect(records.find((r) => r.spanId === "trace_1")).toMatchObject({ spanType: "run_end" });
  });
});
