import { beforeEach, describe, expect, it, vi } from "vitest";
import { AIMessage, HumanMessage, SystemMessage, ToolMessage } from "@langchain/core/messages";
import { integrationPayload, UncoilClient, UncoilLangGraphHandler } from "../src/index";

const records: any[] = [];
const telemetry = new UncoilClient({ apiKey: "test-key" });
telemetry.ingest = vi.fn(async (data: any) => {
  records.push({ ...data });
});
beforeEach(() => records.splice(0));
const make = () => new UncoilLangGraphHandler({ client: telemetry });

describe("UncoilLangGraphHandler", () => {
  it("records LangChain messages as chat messages, not as serialised classes", async () => {
    const sent: any[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response("{}"); }));
    try {
      const h = new UncoilLangGraphHandler({ client: new UncoilClient({ apiKey: "test-key" }) });
      const question = new HumanMessage("Where is A1?");
      const reply = new AIMessage({ content: "", tool_calls: [{ id: "call_1", name: "get_order", args: { id: "A1" } }] });
      const found = new ToolMessage({ content: "shipped", tool_call_id: "call_1", name: "get_order" });
      h.handleChainStart({ name: "graph" }, { messages: [question] }, "c1");
      h.handleChatModelStart({}, [[new SystemMessage("Use tools"), question]], "l1", "c1");
      h.handleLLMEnd({ generations: [[{ text: "", message: reply }]] }, "l1");
      h.handleToolStart({ name: "get_order" }, "{}", "t1", "c1");
      h.handleToolEnd(found, "t1");
      h.handleChainEnd({ messages: [question, reply, found, new AIMessage("It shipped.")] }, "c1");
      await vi.waitFor(() => expect(sent).toHaveLength(3));
    } finally { vi.unstubAllGlobals(); }
    const step = (id: string) => sent.find((s) => s.spanId === id);
    const asks = { role: "assistant", content: "", tool_calls: [{ id: "call_1", type: "function", function: { name: "get_order", arguments: '{"id":"A1"}' } }] };
    const user = { role: "user", content: "Where is A1?" };
    expect(JSON.parse(step("l1").input)).toEqual([{ role: "system", content: "Use tools" }, user]);
    expect(JSON.parse(step("l1").output)).toEqual([{ message: asks }]);
    expect(step("t1").output).toBe("shipped");
    expect(JSON.parse(step("c1").input)).toEqual({ messages: [user] });
    expect(JSON.parse(step("c1").output)).toEqual({
      messages: [user, asks, { role: "tool", content: "shipped", name: "get_order", tool_call_id: "call_1" }, { role: "assistant", content: "It shipped." }],
    });
  });

  it("keeps what explains an odd reply or tool result", () => {
    const text = (value: unknown) => JSON.parse(integrationPayload(value));
    const h = make();
    const reply = new AIMessage({ content: "", response_metadata: { finish_reason: "length" }, additional_kwargs: { refusal: "no" }, invalid_tool_calls: [{ id: "1", name: "f", args: "{bad", error: "not JSON" }] });
    h.handleLLMStart({}, ["hi"], "l1");
    h.handleLLMEnd({ generations: [[{ text: "", message: reply }]] }, "l1");
    expect(records[0]).toMatchObject({ metadata: { finishReason: "length" }, tags: ["truncated"] });
    expect(text(records[0].output)[0].message).toMatchObject({ refusal: "no", invalid_tool_calls: [{ args: "{bad" }] });

    // Older providers leave the calls as the model sent them.
    const call = { id: "1", type: "function", function: { name: "f", arguments: "{}" } };
    expect(text(new AIMessage({ content: "", additional_kwargs: { tool_calls: [call] as any } }))).toEqual({ role: "assistant", content: "", tool_calls: [call] });
    expect(text(new AIMessage({ content: "", additional_kwargs: { function_call: call.function } })).function_call).toEqual(call.function);
    expect(text(new AIMessage({ content: "", tool_calls: [{ name: "f", args: { n: 1n } }] })).tool_calls[0].function.arguments).toBe('{"n":"1"}');

    const failed = new ToolMessage({ content: "no such order", tool_call_id: "1", status: "error" });
    h.handleToolStart({ name: "t" }, "x", "t1");
    h.handleToolEnd(failed, "t1");
    expect(text(records[1].output)).toEqual({ role: "tool", content: "no such order", tool_call_id: "1", status: "error" });
    expect(text(new ToolMessage({ content: "see chart", tool_call_id: "1", artifact: [1, 2] })).artifact).toEqual([1, 2]);
  });

  it("links nested chain, tool and llm runs under one run id", () => {
    const h = make();
    h.handleChainStart({ name: "graph" }, { q: 1 }, "c1");
    h.handleToolStart({ name: "search" }, "x", "t1", "c1");
    h.handleToolEnd("hit", "t1");
    h.handleLLMStart({}, ["hi"], "l1", "c1", { invocation_params: { model: "m-1" } });
    h.handleLLMNewToken("a", 0, "l1");
    h.handleLLMEnd({ generations: [[{ text: "ok" }]], llmOutput: { tokenUsage: { promptTokens: 7, completionTokens: 2 } } }, "l1");
    h.handleChainEnd({ done: true }, "c1");
    expect(records.map((r) => r.spanId)).toEqual(["t1", "l1", "c1"]);
    expect(new Set(records.map((r) => r.runId))).toEqual(new Set(["c1"]));
    expect(records[0]).toMatchObject({ spanType: "tool_call", toolName: "search", parentSpanId: "c1", output: "hit" });
    expect(records[1]).toMatchObject({ spanType: "llm_call", modelId: "m-1", inputTokens: 7, outputTokens: 2 });
    expect(records[1].ttftMs).toBeGreaterThanOrEqual(0);
    expect(records[2]).toMatchObject({ spanType: "run_end", toolName: "graph" });
  });

  it("records retriever steps with the query and the documents found", () => {
    const h = make();
    h.handleChainStart({ name: "rag" }, {}, "c1");
    h.handleRetrieverStart({ id: ["langchain", "retrievers", "VectorStoreRetriever"] }, "refund policy", "r1", "c1");
    h.handleRetrieverEnd([{ pageContent: "Refunds within 30 days", metadata: {} }], "r1");
    h.handleRetrieverStart({}, "missing", "r2", "c1");
    h.handleRetrieverError(new Error("index offline"), "r2");
    h.handleChainEnd({}, "c1");
    expect(records[0]).toMatchObject({ spanType: "retrieval", toolName: "VectorStoreRetriever", input: "refund policy", parentSpanId: "c1" });
    expect(JSON.stringify(records[0].output)).toContain("Refunds within 30 days");
    expect(records[1]).toMatchObject({ spanType: "retrieval", errorMessage: "index offline" });
  });

  it("records errors with their type and message", () => {
    const h = make();
    h.handleChainStart({}, {}, "c1");
    h.handleToolStart({}, "x", "t1", "c1");
    h.handleToolError(new RangeError("tool failed"), "t1");
    h.handleChainError(new Error("chain failed"), "c1");
    expect(records[0]).toMatchObject({ errorType: "RangeError", errorMessage: "tool failed" });
    expect(records[1]).toMatchObject({ spanType: "error", errorType: "Error", errorMessage: "chain failed" });
  });

  it("ignores duplicate starts and unknown ids, and finishes a run once", () => {
    const h = make();
    h.handleChainStart({}, {}, "c1");
    h.handleChainStart({}, {}, "c1");
    h.handleChainEnd({}, "missing");
    h.handleLLMNewToken("a", 0, "missing");
    h.handleChainEnd({}, "c1");
    h.handleChainEnd({}, "c1");
    expect(records).toHaveLength(1);
  });

  it("falls back to default names and reads usage_metadata", () => {
    const h = make();
    h.handleChainStart({}, {}, "c1");
    h.handleChatModelStart({}, [], "l1", "c1");
    h.handleLLMEnd({ generations: [[{ message: { usage_metadata: { input_tokens: 3, output_tokens: 1 } } }]] }, "l1");
    h.handleChainEnd({}, "c1");
    expect(records[0]).toMatchObject({ toolName: "model", inputTokens: 3, outputTokens: 1 });
    expect(records[1].toolName).toBe("graph");
  });

  it("falls back to usage_metadata when llmOutput.tokenUsage is empty", () => {
    const h = make();
    h.handleLLMStart({}, ["hi"], "l1", undefined, { invocation_params: { model: "m-1" } });
    h.handleLLMEnd({ llmOutput: { tokenUsage: {} }, generations: [[{ text: "ok", message: { usage_metadata: { input_tokens: 11, output_tokens: 4 } } }]] }, "l1");
    expect(records[0]).toMatchObject({ inputTokens: 11, outputTokens: 4 });
  });

  it("keeps cache details from usage_metadata", () => {
    const h = make();
    h.handleLLMStart({}, ["hi"], "l1", undefined, { invocation_params: { model: "m-1" } });
    const usage_metadata = { input_tokens: 20, output_tokens: 3, total_tokens: 23, input_token_details: { cache_read: 15 } };
    h.handleLLMEnd({ generations: [[{ text: "ok", message: { usage_metadata } }]] }, "l1");
    expect(records[0]).toMatchObject({ inputTokens: 20, outputTokens: 3 });
    expect(records[0].metadata.usage).toMatchObject({ total_tokens: 23, input_token_details: { cache_read: 15 } });
  });

  it("keeps cache details when llmOutput.tokenUsage has counts too, without adding them to the input", () => {
    const h = make();
    h.handleLLMStart({}, ["hi"], "l1", undefined, { invocation_params: { model: "m-1" } });
    const usage_metadata = { input_tokens: 20, output_tokens: 3, total_tokens: 23, input_token_details: { cache_read: 15 } };
    h.handleLLMEnd({ llmOutput: { tokenUsage: { promptTokens: 20, completionTokens: 3, totalTokens: 23 } }, generations: [[{ text: "ok", message: { usage_metadata } }]] }, "l1");
    expect(records[0]).toMatchObject({ inputTokens: 20, outputTokens: 3 });
    expect(records[0].metadata.usage).toMatchObject({ promptTokens: 20, input_token_details: { cache_read: 15 } });
  });

  it("honors captureInput and captureOutput", () => {
    const h = new UncoilLangGraphHandler({ client: telemetry, captureInput: false, captureOutput: false });
    h.handleToolStart({ name: "t" }, "secret", "t1");
    h.handleToolEnd("secret", "t1");
    expect(records[0]).toMatchObject({ input: "[not captured]", output: "[not captured]" });
  });
});
