import { beforeEach, describe, expect, it, vi } from "vitest";
import { UncoilClient, UncoilTracingProcessor, traceAgent } from "../src/index";

// These tests look at text that is only sent with this setting on. all-text.test.ts covers the default.
process.env.UNCOIL_CAPTURE_ALL_TEXT = "true";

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

  it("joins the run of the traced function around it, unless it is for another project or session", async () => {
    const play = async (p: UncoilTracingProcessor, traceId: string, groupId?: string) => {
      await p.onTraceStart({ traceId, name: "support", groupId });
      const agent = { ...span(`${traceId}-a`, null, { type: "agent", name: "triage" }), traceId };
      await p.onSpanStart(agent);
      await p.onSpanEnd(agent);
      await p.onTraceEnd({ traceId, name: "support" });
    };
    const other = new UncoilClient({ apiKey: "other-key" });
    other.ingest = vi.fn(async (data: any) => { records.push({ ...data, other: true }); });
    const sent = vi.spyOn(UncoilClient.prototype, "ingest").mockImplementation(async (data: any) => { records.push({ ...data }); });
    const answer = traceAgent(async () => {
      await play(new UncoilTracingProcessor(), "one");
      await play(new UncoilTracingProcessor({ client: telemetry }), "two");
      await play(new UncoilTracingProcessor({ client: other }), "three");
      await play(new UncoilTracingProcessor(), "four", "another-chat");
    }, { apiKey: "test-key", name: "bot", sessionId: "chat-1" });
    await answer();
    sent.mockRestore();

    const root = records.find((r) => r.spanType === "run_end" && r.toolName === "bot");
    const by = (id: string) => records.find((r) => r.spanId === id);
    for (const id of ["one", "two"]) {
      expect(by(id)).toMatchObject({ runId: root.runId, parentSpanId: root.spanId, spanType: "agent", toolName: "support" });
      expect(by(`${id}-a`)).toMatchObject({ runId: root.runId, parentSpanId: id });
    }
    expect(by("three")).toMatchObject({ runId: "three", spanType: "run_end", other: true });
    expect(by("three").parentSpanId).toBeUndefined();
    expect(by("four")).toMatchObject({ runId: "four", spanType: "run_end", sessionId: "another-chat" });
  });

  it.each([
    ["support", {}, "support"],
    ["Agent workflow", {}, "triage"],
    ["support", { name: "mine" }, "mine"],
  ])("names a run after its workflow (%s), or else its first agent, unless the app names it", async (workflow, options, expected) => {
    const p = new UncoilTracingProcessor({ client: telemetry, ...options });
    await p.onTraceStart({ traceId: "trace_1", name: workflow });
    for (const name of ["triage", "billing"]) {
      const agent = span(name, null, { type: "agent", name });
      await p.onSpanStart(agent);
      await p.onSpanEnd(agent);
    }
    await p.onTraceEnd({ traceId: "trace_1", name: workflow });
    expect(records.map((r) => r.traceName)).toEqual([expected, expected, expected]);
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

  // Spans below start empty and are filled in before they end, the way the SDK does it.
  const step = async (p: UncoilTracingProcessor, s: any, filled: any = {}, error: any = null) => {
    await p.onSpanStart(s);
    Object.assign(s.spanData, filled);
    s.error = error;
    await p.onSpanEnd(s);
  };
  const by = (id: string) => records.find((r) => r.spanId === id);

  it("keeps values the SDK only fills in after a span starts", async () => {
    const p = new UncoilTracingProcessor({ client: telemetry });
    await p.onTraceStart({ traceId: "trace_1", name: "flow" });
    await step(p, span("f1", null, { type: "function", name: "lookup", input: "", output: "" }), { input: '{"id":7}', output: "found" });
    await step(p, span("m1", null, { type: "response" }), { _input: "refund?", _response: { model: "m-1", output: [] } });
    await step(p, span("h1", null, { type: "handoff", from_agent: "triage" }), { to_agent: "billing" });
    const completion = { model: "m-2", usage: { prompt_tokens: 9, completion_tokens: 3 } };
    await step(p, span("g1", null, { type: "generation" }), { input: [{ role: "user", content: "hi" }], output: [completion] });
    expect(by("f1")).toMatchObject({ input: '{"id":7}', output: "found" });
    expect(by("m1")).toMatchObject({ input: "refund?", modelId: "m-1" });
    expect(by("h1")).toMatchObject({ toolName: "handoff: triage -> billing" });
    expect(by("g1")).toMatchObject({ input: [{ role: "user", content: "hi" }], modelId: "m-2", inputTokens: 9, outputTokens: 3 });
  });

  it("keeps late inputs out when input capture is off", async () => {
    const p = new UncoilTracingProcessor({ client: telemetry, captureInput: false });
    await step(p, span("f1", null, { type: "function", name: "lookup", input: "" }), { input: '{"id":7}' });
    expect(by("f1").input).toBe("[not captured]");
  });

  it("shows the cause next to the SDK's generic error message", async () => {
    const p = new UncoilTracingProcessor({ client: telemetry });
    const tool = (id: string) => span(id, null, { type: "function", name: "charge", input: "{}" });
    await step(p, tool("f1"), {}, { message: "Error running tool", data: { tool_name: "charge", error: "Error: order missing" } });
    await step(p, tool("f2"), {}, { message: "Error in agent run", data: { error: "Error" } });
    expect(by("f1").errorMessage).toBe("Error running tool: Error: order missing");
    expect(by("f2").errorMessage).toBe("Error in agent run");
  });

  it("uses the trace's group and user on every step of that run only", async () => {
    const p = new UncoilTracingProcessor({ client: telemetry });
    await p.onTraceStart({ traceId: "trace_1", name: "flow", groupId: "chat-1", metadata: { user_id: "user-1" } });
    await p.onTraceStart({ traceId: "trace_2", name: "flow", groupId: null, metadata: {} });
    await step(p, span("f1", null, { type: "function", name: "lookup" }));
    await p.onTraceEnd({ traceId: "trace_1" });
    await p.onTraceEnd({ traceId: "trace_2" });
    for (const id of ["f1", "trace_1"]) expect(by(id)).toMatchObject({ sessionId: "chat-1", endUserId: "user-1" });
    expect(by("trace_2").sessionId).toBeUndefined();
    expect(by("trace_2").endUserId).toBeUndefined();
  });

  const boom = { message: "Error in agent run", data: { error: "Error: boom" } };
  const begin = async (p: UncoilTracingProcessor) => p.onTraceStart({ traceId: "trace_1", name: "flow" });
  const model = (id: string, parent: string) => span(id, parent, { type: "generation", input: [{ role: "user", content: "hi" }] });

  it("fails the run when an agent run failed, and not when a retry worked", async () => {
    const p = new UncoilTracingProcessor({ client: telemetry });
    await begin(p);
    const task = span("k1", null, { type: "task", name: "flow" });
    await p.onSpanStart(task);
    await step(p, model("m1", "k1"));
    await p.onSpanEnd({ ...task, error: boom });
    await p.onTraceEnd({ traceId: "trace_1" });
    expect(by("trace_1")).toMatchObject({ spanType: "error", errorMessage: "Error in agent run: Error: boom" });

    records.splice(0);
    await begin(p);
    await step(p, span("a1", null, { type: "agent", name: "bot" }), {}, boom);
    await step(p, span("a2", null, { type: "agent", name: "bot" }));
    await p.onTraceEnd({ traceId: "trace_1" });
    expect(by("trace_1")).toMatchObject({ spanType: "run_end" });
    expect(by("trace_1").errorMessage).toBeUndefined();
  });

  it("keeps a failure when an agent that was already running in parallel succeeds later", async () => {
    const p = new UncoilTracingProcessor({ client: telemetry });
    await begin(p);
    const bad = span("a1", null, { type: "agent", name: "bad" });
    const good = span("a2", null, { type: "agent", name: "good" });
    await p.onSpanStart(bad);
    await p.onSpanStart(good);
    await p.onSpanEnd({ ...bad, error: boom });
    await p.onSpanEnd(good);
    await p.onTraceEnd({ traceId: "trace_1" });
    expect(by("trace_1").spanType).toBe("error");
  });

  it.each([
    ["hands off", null],
    ["calls an agent as a tool", { type: "function", name: "ask", input: "{}" }],
  ])("keeps a failure when a parallel run %s after it", async (_, between) => {
    const p = new UncoilTracingProcessor({ client: telemetry });
    await begin(p);
    const bad = span("k1", null, { type: "task", name: "bad" });
    const good = span("k2", null, { type: "task", name: "good" });
    await p.onSpanStart(bad);
    await p.onSpanStart(good);
    await p.onSpanEnd({ ...bad, error: boom });
    if (between) await p.onSpanStart(span("f1", "k2", between));
    await step(p, span("a2", between ? "f1" : "k2", { type: "agent", name: "second" }));
    await p.onSpanEnd(good);
    await p.onTraceEnd({ traceId: "trace_1" });
    expect(by("trace_1").spanType).toBe("error");
  });

  it("shows why a run failed before any model call", async () => {
    const p = new UncoilTracingProcessor({ client: telemetry });
    await begin(p);
    const task = span("k1", null, { type: "task", name: "flow" });
    await p.onSpanStart(task);
    await step(p, span("a1", "k1", { type: "agent", name: "bot" }), {}, boom);
    await p.onSpanEnd({ ...task, error: boom });
    await p.onTraceEnd({ traceId: "trace_1" });
    for (const id of ["a1", "trace_1"]) expect(by(id).errorMessage).toBe("Error in agent run: Error: boom");
  });

  it("leaves the cause out inside a task too, once a model call came without its content", async () => {
    const p = new UncoilTracingProcessor({ client: telemetry });
    await begin(p);
    const task = span("k1", null, { type: "task", name: "flow" });
    await p.onSpanStart(task);
    await step(p, span("m1", "k1", { type: "generation" }));
    await p.onSpanEnd({ ...task, error: boom });
    await p.onTraceEnd({ traceId: "trace_1" });
    expect(by("trace_1").errorMessage).toBe("Error in agent run");
  });

  it("completes the run when an agent copes with a failed agent it called as a tool", async () => {
    const p = new UncoilTracingProcessor({ client: telemetry });
    await begin(p);
    const main = span("a1", null, { type: "agent", name: "main" });
    const tool = span("f1", "a1", { type: "function", name: "ask", input: "" });
    await p.onSpanStart(main);
    await p.onSpanStart(tool);
    await step(p, span("a2", "f1", { type: "agent", name: "sub" }), {}, boom);
    await p.onSpanEnd(tool);
    await p.onSpanEnd(main);
    await p.onTraceEnd({ traceId: "trace_1" });
    expect(by("trace_1").spanType).toBe("run_end");
  });

  it("completes a run whose turn limit was handled", async () => {
    const p = new UncoilTracingProcessor({ client: telemetry });
    await begin(p);
    await step(p, span("a1", null, { type: "agent", name: "bot" }), {}, { message: "Max turns exceeded", data: { max_turns: 2 } });
    await p.onTraceEnd({ traceId: "trace_1" });
    expect(by("a1").errorMessage).toBe("Max turns exceeded");
    expect(by("trace_1").spanType).toBe("run_end");
  });

  // With traceIncludeSensitiveData off, older Agents SDK versions leave inputs empty but still fill in data.error.
  it("leaves the cause out when the runner hides sensitive data, even if an agent called as a tool does not", async () => {
    const p = new UncoilTracingProcessor({ client: telemetry });
    await begin(p);
    const main = span("a1", null, { type: "agent", name: "main" });
    const tool = span("f1", "a1", { type: "function", name: "ask", input: "", output: "" });
    const sub = span("a2", "f1", { type: "agent", name: "sub" });
    await p.onSpanStart(main);
    await step(p, span("m0", "a1", { type: "generation" }));
    await p.onSpanStart(tool);
    await p.onSpanStart(sub);
    await step(p, model("m1", "a2"));
    await p.onSpanEnd({ ...sub, error: boom });
    const secret = (message: string) => ({ message, data: { error: "Error: private text" } });
    tool.spanData.output = "private text";
    await p.onSpanEnd({ ...tool, error: secret("Error running tool") });
    await p.onSpanEnd({ ...main, error: secret("Error in agent run") });
    await p.onTraceEnd({ traceId: "trace_1" });
    expect(by("a2").errorMessage).toBe("Error in agent run: Error: boom");
    expect(by("f1").errorMessage).toBe("Error running tool");
    expect(by("a1").errorMessage).toBe("Error in agent run");
    expect(by("trace_1").errorMessage).toBe("Error in agent run");
  });
});
