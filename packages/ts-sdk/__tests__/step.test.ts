import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UncoilClient, span } from "../src/index";

type Sent = Record<string, unknown>;
let sent: Sent[] = [];

beforeEach(() => {
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response("{}", { status: 200 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

const client = () => new UncoilClient({ apiKey: "uncoil_sk_live_eu_abcdefghijklmnop" });
const flush = () => new Promise((resolve) => setTimeout(resolve, 5));
const sentStep = (name: string) => sent.find((s) => s.toolName === name)!;

describe("Step.set", () => {
  it("sends model, tokens and cost as span fields and the rest as metadata", async () => {
    await span("chat", (step) => {
      step.set({ model: "claude-test", inputTokens: 12, outputTokens: 4, costUsd: 0.25, foo: "bar" });
    }, { type: "llm", client: client() });
    await flush();
    const s = sentStep("chat");
    expect(s).toMatchObject({ modelId: "claude-test", inputTokens: 12, outputTokens: 4, costUsd: 0.25 });
    expect(s.metadata).toMatchObject({ foo: "bar" });
    expect(s.metadata).not.toHaveProperty("model");
    expect(s.metadata).not.toHaveProperty("inputTokens");
    expect(s.metadata).not.toHaveProperty("outputTokens");
    expect(s.metadata).not.toHaveProperty("costUsd");
  });

  it("puts the fields of a metadata object straight into metadata", async () => {
    await span("lookup", (step) => {
      step.set({ metadata: { index: "docs", hits: 3 }, hits: 4 });
      step.set({ metadata: null }).set({ metadata: { page: 2 } });
    }, { metadata: { team: "search" }, client: client() });
    await span("plain", (step) => { step.set({ metadata: "a note" }); }, { client: client() });
    await flush();
    expect(sentStep("lookup").metadata).toMatchObject({ team: "search", index: "docs", hits: 4, page: 2 });
    expect(sentStep("lookup").metadata).not.toHaveProperty("metadata");
    expect(sentStep("plain").metadata).toMatchObject({ metadata: "a note" });
  });

  it("sends time to first token as the ttftMs span field, not metadata", async () => {
    await span("chat", (step) => { step.set({ model: "claude-test", ttftMs: 284 }); }, { type: "llm", client: client() });
    await flush();
    const s = sentStep("chat");
    expect(s.ttftMs).toBe(284);
    expect(s.metadata).not.toHaveProperty("ttftMs");
  });

  it.each([
    [async () => "hi", { spanType: "run_end", output: "hi" }],
    [async () => { throw new TypeError(""); }, { spanType: "error", errorType: "TypeError", errorMessage: "TypeError" }],
  ])("ends the run of a step outside any run (%#)", async (work, ending) => {
    const c = client();
    await span<unknown>("lone", () => span<unknown>("inner", work, { client: c }), { client: c, input: "q", type: "tool" }).catch(() => {});
    await flush();
    const [inner, lone, root] = sent;
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((s) => s.runId)).size).toBe(1);
    expect([inner.parentSpanId, lone.parentSpanId]).toEqual([lone.spanId, root.spanId]);
    expect(root).toMatchObject({ ...ending, toolName: "lone", input: "q", costUsd: 0 });
    expect(root).not.toHaveProperty("parentSpanId");
    const { spanType: _type, ...facts } = ending;
    expect(inner).toMatchObject(facts);
  });

  it("lets a plain step outside any run end its run itself, unless it has a cost to keep", async () => {
    const c = client();
    await span("plain", () => span("inner", () => 1, { client: c, type: "tool" }), { client: c });
    await span("priced", (step) => { step.set({ costUsd: 0.5 }); }, { client: c });
    await flush();
    expect(sent.map((s) => [s.toolName, s.spanType])).toEqual([["inner", "tool"], ["plain", "run_end"], ["priced", "span"], ["priced", "run_end"]]);
    expect(sent[0].parentSpanId).toBe(sent[1].spanId);
    expect(sent.map((s) => s.costUsd)).toEqual([0, 0, 0.5, 0]);
  });

  it("drops non-finite or negative numbers, reports bad_number once, and still sends the span", async () => {
    const errors: string[] = [];
    const c = new UncoilClient({ apiKey: "uncoil_sk_live_eu_abcdefghijklmnop", onError: (e) => errors.push(e.code) });
    await span("chat", (step) => {
      step.set({ inputTokens: NaN, outputTokens: 0, costUsd: -1 });
      step.set({ inputTokens: Infinity });
    }, { type: "llm", client: c });
    await flush();
    const s = sentStep("chat");
    expect(s).toMatchObject({ outputTokens: 0 });
    expect(s).not.toHaveProperty("inputTokens");
    expect(s.costUsd).toBe(0);
    expect(errors).toEqual(["bad_number"]);
  });

  it.each([NaN, Infinity, null])("sends a step whose cost is %s without a cost and marks it unknown", async (costUsd) => {
    const errors: string[] = [];
    const c = new UncoilClient({ apiKey: "uncoil_sk_live_eu_abcdefghijklmnop", onError: (e) => errors.push(e.code) });
    c.ingest({ spanType: "llm_call", toolName: "raw", input: "hi", output: "ok", latencyMs: 1, costUsd: costUsd as number });
    await span("stepped", (step) => { step.set({ costUsd: costUsd as number }); }, { type: "llm", client: c });
    await span("corrected", (step) => { step.set({ costUsd: costUsd as number }); step.set({ costUsd: 0.2 }); }, { type: "llm", client: c });
    const policy = { enforcementMode: "enforce" as const, fallbackChain: [], retryPolicy: { maxAttempts: 0, backoffMs: 0, backoffMultiplier: 1, retryableErrors: [] } };
    await c.orchestrate({ policy, model: "orchestrated", input: "hi", call: async () => "ok", calculateCost: () => costUsd as number });
    await flush();
    expect(sentStep("raw")).not.toHaveProperty("costUsd");
    expect(sentStep("raw").metadata).toMatchObject({ costUnknown: true });
    expect(sentStep("stepped")).toMatchObject({ costUsd: 0, metadata: { costUnknown: true } });
    expect(sentStep("corrected").costUsd).toBe(0.2);
    expect(sentStep("corrected").metadata).not.toHaveProperty("costUnknown");
    const orchestrated = sent.find((s) => s.modelId === "orchestrated")!;
    expect(orchestrated).not.toHaveProperty("costUsd");
    expect(orchestrated.metadata).toMatchObject({ costUnknown: true });
    expect(sent.some((s) => "incrementUsd" in s)).toBe(false); // never counted toward a spend cap
    expect(errors).toEqual(["bad_number"]);
  });

  it("returns the answer and calls the model once when calculateCost throws", async () => {
    const errors: string[] = [];
    const c = new UncoilClient({ apiKey: "uncoil_sk_live_eu_abcdefghijklmnop", onError: (e) => errors.push(e.message) });
    const policy = { enforcementMode: "enforce" as const, fallbackChain: ["backup"], retryPolicy: { maxAttempts: 2, backoffMs: 0, backoffMultiplier: 1, retryableErrors: [] } };
    const call = vi.fn(async () => "ok");
    await expect(c.orchestrate({ policy, model: "unpriced", input: "hi", call, calculateCost: () => { throw new Error("no price"); } })).resolves.toBe("ok");
    await flush();
    expect(call).toHaveBeenCalledTimes(1);
    // The model call, then the step that ends the run as completed.
    expect(sent.map((s) => s.spanType)).toEqual(["llm_call", "run_end"]);
    expect(sent[0]).toMatchObject({ metadata: { costUnknown: true } });
    expect(sent[1]).not.toHaveProperty("errorMessage");
    expect(errors).toEqual([expect.stringContaining("calculateCost threw (no price) for unpriced")]);
  });

  it("keeps earlier values when a later call passes undefined", async () => {
    await span("chat", (step) => {
      step.set({ model: "claude-test", inputTokens: 12, outputTokens: 4, costUsd: 0.25 });
      step.set({ model: undefined, inputTokens: undefined, outputTokens: undefined, costUsd: undefined, foo: "later" });
    }, { type: "llm", client: client() });
    await flush();
    const s = sentStep("chat");
    expect(s).toMatchObject({ modelId: "claude-test", inputTokens: 12, outputTokens: 4, costUsd: 0.25 });
    expect(s.metadata).toMatchObject({ foo: "later" });
  });

  it("merges metadata from the step options with metadata set later", async () => {
    await span("chat", (step) => { step.set({ foo: "bar" }); }, { metadata: { team: "search" }, client: client() });
    await flush();
    expect(sentStep("chat").metadata).toMatchObject({ team: "search", foo: "bar" });
  });
});

describe("Step.setOutput", () => {
  it("wins over the callback's return value", async () => {
    const result = await span("search", (step) => {
      step.setOutput("chosen output");
      return "returned value";
    }, { type: "tool", client: client() });
    await flush();
    expect(result).toBe("returned value");
    expect(sentStep("search").output).toBe("chosen output");
  });

  it("falls back to the return value when no output was set", async () => {
    await span("search", () => "returned value", { type: "tool", client: client() });
    await flush();
    expect(sentStep("search").output).toBe("returned value");
  });
});
