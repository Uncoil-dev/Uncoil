import { ChatOpenAI } from "@langchain/openai";
import { tool } from "@langchain/core/tools";
import { HumanMessage } from "@langchain/core/messages";
import { Annotation, MessagesAnnotation, StateGraph, START, END } from "@langchain/langgraph";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import { z } from "zod";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import OpenAI from "openai";
import { UncoilLangGraphHandler, span, traceAgent } from "../src/index";
import { initTargets } from "../src/integrations/auto";
import { MockIngest, MockProvider, byType, isOneTree } from "./helpers";

const provider = new MockProvider();
const ingest = new MockIngest();
beforeAll(async () => {
  await provider.start();
  await ingest.start();
  // The returned function is the suite teardown.
  return async () => { await provider.stop(); await ingest.stop(); };
});
beforeEach(() => { ingest.reset(); });

const model = (extra = {}) => new ChatOpenAI({ apiKey: "sk-lab", model: "gpt-4o-mini", maxRetries: 0, configuration: { baseURL: `${provider.url}/v1` }, ...extra });
const handler = (options = {}) => new UncoilLangGraphHandler({ client: ingest.client(), ...options });
const lookup = tool(async ({ q }: { q: string }) => `result for ${q}`, { name: "lookup", description: "look up", schema: z.object({ q: z.string() }) });

describe("LangChain.js chat model", () => {
  it("records invoke with model, usage and output", async () => {
    provider.reset({ kind: "text", text: "Hello from LangChain", input: 13, output: 5 });
    const result = await model().invoke("hi", { callbacks: [handler()] });
    expect(result.content).toBe("Hello from LangChain");
    const spans = await ingest.collected();
    expect(ingest.rejected).toEqual([]);
    // A model call with no enclosing run is its own run, so its step is recorded as the run's end.
    expect(spans).toHaveLength(1);
    expect(spans[0]).toMatchObject({ modelId: "gpt-4o-mini", inputTokens: 13, outputTokens: 5 });
  });

  it("records a streamed call with usage and first-token time", async () => {
    provider.reset({ kind: "text", text: "tokens arrive one by one", input: 9, output: 6 });
    const chunks = [];
    for await (const c of await model({ streamUsage: true }).stream("hi", { callbacks: [handler()] })) chunks.push(c);
    expect(chunks.length).toBeGreaterThan(1);
    const [llm] = await ingest.collected();
    expect(llm).toMatchObject({ inputTokens: 9, outputTokens: 6 });
    expect(llm.ttftMs).toBeTypeOf("number");
  });

  it("records a provider error as a failed model step", async () => {
    provider.reset({ kind: "error", status: 500, message: "gateway exploded" });
    await expect(model().invoke("hi", { callbacks: [handler()] })).rejects.toThrow();
    const spans = await ingest.collected();
    const failed = spans.filter((s) => s.errorType);
    expect(failed.length).toBeGreaterThan(0);
    expect(failed.some((s) => /gateway exploded/.test(s.errorMessage))).toBe(true);
  });

  it("does not leak the API key into any recorded span", async () => {
    provider.reset({ kind: "text", text: "ok", input: 1, output: 1 });
    await model({ apiKey: "sk-proj-abcdefghijklmnopqrstuvwx" }).invoke("hi", { callbacks: [handler()] });
    expect(JSON.stringify(await ingest.collected())).not.toContain("sk-proj-abcdefghijklmnopqrstuvwx");
  });

  it("nests under an active span from traceAgent", async () => {
    provider.reset({ kind: "text", text: "ok", input: 1, output: 1 });
    await traceAgent(async () => span("step", async () => model().invoke("hi", { callbacks: [handler()] })), { ...ingest.config(), name: "outer" })();
    const spans = await ingest.collected();
    expect(new Set(spans.map((s) => s.runId)).size).toBe(1);
    expect(isOneTree(spans)).toBe(true);
  });
});

describe("LangGraph agent loop", () => {
  const graph = () => {
    const bound = model().bindTools([lookup]);
    const tools = new ToolNode([lookup]);
    return new StateGraph(MessagesAnnotation)
      .addNode("agent", async (state) => ({ messages: [await bound.invoke(state.messages)] }))
      .addNode("tools", tools)
      .addEdge(START, "agent")
      .addConditionalEdges("agent", (state) => ((state.messages.at(-1) as any).tool_calls?.length ? "tools" : END))
      .addEdge("tools", "agent")
      .compile();
  };

  it("records graph, model steps and the tool as one tree", async () => {
    provider.reset(
      { kind: "tools", calls: [{ name: "lookup", args: { q: "uncoil" } }], input: 20, output: 6 },
      { kind: "text", text: "done", input: 40, output: 3 },
    );
    const result = await graph().invoke({ messages: [new HumanMessage("find uncoil")] }, { callbacks: [handler()] });
    expect(result.messages.at(-1)?.content).toBe("done");
    const spans = await ingest.collected();
    expect(ingest.rejected).toEqual([]);
    expect(isOneTree(spans)).toBe(true);
    expect(byType(spans, "llm_call")).toHaveLength(2);
    expect(byType(spans, "tool_call").some((s) => s.toolName === "lookup")).toBe(true);
    expect(byType(spans, "llm_call").map((s) => s.inputTokens).sort()).toEqual([20, 40]);
  });

  it("records parallel tool calls from one model reply", async () => {
    provider.reset(
      { kind: "tools", calls: [{ name: "lookup", args: { q: "a" } }, { name: "lookup", args: { q: "b" } }], input: 20, output: 6 },
      { kind: "text", text: "done", input: 40, output: 3 },
    );
    await graph().invoke({ messages: [new HumanMessage("x")] }, { callbacks: [handler()] });
    const spans = await ingest.collected();
    const tools = byType(spans, "tool_call").filter((s) => s.toolName === "lookup");
    expect(tools).toHaveLength(2);
    expect(isOneTree(spans)).toBe(true);
  });

  it("records a tool that throws as a failed step", async () => {
    const bad = tool(async () => { throw new Error("db unreachable"); }, { name: "lookup", description: "x", schema: z.object({ q: z.string() }) });
    provider.reset({ kind: "tools", calls: [{ name: "lookup", args: { q: "a" } }], input: 20, output: 6 });
    const bound = model().bindTools([bad]);
    const g = new StateGraph(MessagesAnnotation)
      .addNode("agent", async (state) => ({ messages: [await bound.invoke(state.messages)] }))
      .addNode("tools", new ToolNode([bad], { handleToolErrors: false }))
      .addEdge(START, "agent").addEdge("agent", "tools").addEdge("tools", END).compile();
    await expect(g.invoke({ messages: [new HumanMessage("x")] }, { callbacks: [handler()] })).rejects.toThrow(/db unreachable/);
    const spans = await ingest.collected();
    expect(spans.some((s) => s.errorType && /db unreachable/.test(s.errorMessage))).toBe(true);
  });

  it("records a LangChain model once and the app's own call too when init() is on", async () => {
    provider.reset({ kind: "text", text: "from LangChain", input: 20, output: 6 }, { kind: "text", text: "from the app", input: 40, output: 3 }, { kind: "text", text: "streamed", input: 60, output: 9 });
    // The lab has its own copy of openai, so init()'s target is given by path.
    const module = createRequire(import.meta.url).resolve("openai/resources/chat/completions");
    const off = initTargets([{ provider: "openai", endpoint: "chat.completions.create", module, exportName: "Completions" }], { client: ingest.client() });
    try {
      const openai = new OpenAI({ apiKey: "sk-lab", baseURL: `${provider.url}/v1`, maxRetries: 0 });
      const g = new StateGraph(MessagesAnnotation)
        .addNode("both", async (state) => {
          const reply = await model().invoke(state.messages);
          await openai.chat.completions.create({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] });
          for await (const _ of await model({ streamUsage: true }).stream("streamed question"));
          return { messages: [reply] };
        })
        .addEdge(START, "both").addEdge("both", END).compile();
      await g.invoke({ messages: [new HumanMessage("x")] }, { callbacks: [handler()] });
    } finally {
      off();
    }
    const spans = await ingest.collected();
    expect(isOneTree(spans)).toBe(true);
    expect(byType(spans, "llm_call").map((s) => s.inputTokens).sort()).toEqual([20, 40, 60]);
  });
});
