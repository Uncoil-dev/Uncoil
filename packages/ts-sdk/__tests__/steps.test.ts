import { describe, it, expect, vi, afterEach, onTestFinished } from "vitest";
import { withErrorCode } from "../src/privacy";
import { UncoilClient, span, observe, traceAgent, traceTools, llmCall, currentRunId, currentSpanId, type SpanData } from "../src/index";

class Recorder extends UncoilClient {
  sent: Array<Record<string, any>> = [];
  constructor() { super({ apiKey: "uncoil_sk_live_eu_test" }); }
  async ingest(data: SpanData) {
    // Reuse the real span shaping, but capture instead of POSTing.
    const original = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: { body: string }) => { this.sent.push(JSON.parse(init.body)); return new Response("{}"); }) as any;
    try { await super.ingest(data); } finally { globalThis.fetch = original; }
  }
}

const byName = (spans: Array<Record<string, any>>) => Object.fromEntries(spans.map((s) => [s.toolName ?? s.modelId, s]));

describe("steps", () => {
  it("sends llmCall inside traceAgent with the agent's API key", async () => {
    vi.stubEnv("UNCOIL_API_KEY", "uncoil_sk_live_eu_fromenv");
    const requests: Array<{ auth: string; body: Record<string, any> }> = [];
    vi.stubGlobal("fetch", async (_url: string, init: { headers: Record<string, string>; body: string }) => {
      requests.push({ auth: init.headers.Authorization, body: JSON.parse(init.body) });
      return new Response("{}");
    });
    try {
      const agent = traceAgent(async () => {
        await llmCall({ modelId: "m1", input: "q", output: "a" });
      }, { apiKey: "uncoil_sk_live_eu_explicit" });
      await agent();
      const call = requests.find((r) => r.body.spanType === "llm_call");
      expect(call?.auth).toBe("Bearer uncoil_sk_live_eu_explicit");
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it("records which step raised the error an agent throws its own error over", async () => {
    let sent: Array<Record<string, any>> = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return new Response("{}"); });
    onTestFinished(() => { vi.unstubAllGlobals(); });
    const causeWhen = async (rethrow: (error: Error) => Error) => {
      sent = [];
      const client = new UncoilClient({ apiKey: "uncoil_sk_live_eu_test" });
      const charge = observe(async () => { throw new Error("gateway unreachable"); }, { type: "tool", name: "charge_card", client });
      await expect(traceAgent(async () => { try { await charge(); } catch (error) { throw rethrow(error as Error); } }, { name: "book", apiKey: "uncoil_sk_live_eu_test" })()).rejects.toThrow();
      await vi.waitFor(() => expect(sent).toHaveLength(2));
      const { charge_card, book } = byName(sent);
      return { step: charge_card.spanId, cause: book.metadata?.causeStepId };
    };
    const direct = await causeWhen((cause) => new Error("no booking", { cause }));
    expect(direct.cause).toBe(direct.step);
    const deeper = await causeWhen((cause) => new Error("no booking", { cause: new Error("pool closed", { cause }) }));
    expect(deeper.cause).toBe(deeper.step);
    expect((await causeWhen(() => new Error("no booking"))).cause).toBeUndefined();
    expect((await causeWhen((error) => error)).cause).toBeUndefined();
  });

  it("records the cause at each agent that throws its own error", async () => {
    const sent: Array<Record<string, any>> = [], config = { apiKey: "uncoil_sk_live_eu_test" };
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return new Response("{}"); });
    onTestFinished(() => { vi.unstubAllGlobals(); });
    const load = observe(async () => { throw new Error("403"); }, { type: "tool", name: "load" });
    const over = (name: string, inner: () => Promise<unknown>) => traceAgent(async () => { try { await inner(); } catch (cause) { throw new Error(`${name} stopped`, { cause }); } }, { ...config, name });
    await expect(over("office", over("reader", load))()).rejects.toThrow("office stopped");
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    const spans = byName(sent);
    expect(spans.office.metadata.causeStepId).toBe(spans.reader.spanId);
    expect(spans.reader.metadata.causeStepId).toBe(spans.load.spanId);
  });

  it("names the step that threw a shared error object last", async () => {
    const sent: Array<Record<string, any>> = [], shared = new Error("not found");
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return new Response("{}"); });
    onTestFinished(() => { vi.unstubAllGlobals(); });
    const fails = (name: string) => span(name, async () => { throw shared; }, { type: "tool" });
    const agent = traceAgent(async () => {
      await fails("first").catch(() => {});
      try { await span("around", () => fails("second")); } catch (cause) { throw new Error("gave up", { cause }); }
    }, { name: "agent", apiKey: "uncoil_sk_live_eu_test" });
    await expect(agent()).rejects.toThrow("gave up");
    await vi.waitFor(() => expect(sent).toHaveLength(4));
    const spans = byName(sent);
    expect(spans.agent.metadata.causeStepId).toBe(spans.second.spanId);
  });

  it("links nested steps to their parent and root", async () => {
    const client = new Recorder();
    const answer = traceAgent(async (question: string) => {
      await span("plan", async () => {
        await span("search", (step) => { step.setOutput(["doc"]); }, { type: "tool", input: question, client });
        await span("chat", (step) => { step.set({ model: "claude", inputTokens: 10, outputTokens: 3 }); return "reply"; }, { type: "llm", client });
      }, { type: "agent", client });
      return "done";
    }, { apiKey: "uncoil_sk_live_eu_test", name: "answer" });
    // traceAgent builds its own client, so record the root through the same fetch hook.
    const original = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: { body: string }) => { client.sent.push(JSON.parse(init.body)); return new Response("{}"); }) as any;
    try { expect(await answer("why?")).toBe("done"); } finally { globalThis.fetch = original; }
    const spans = byName(client.sent);
    expect(spans.answer.spanType).toBe("run_end");
    expect(spans.answer.parentSpanId).toBeUndefined();
    expect(spans.plan.parentSpanId).toBe(spans.answer.spanId);
    expect(spans.search.parentSpanId).toBe(spans.plan.spanId);
    expect(spans.chat.parentSpanId).toBe(spans.plan.spanId);
    expect(spans.chat).toMatchObject({ modelId: "claude", inputTokens: 10, outputTokens: 3, output: "reply" });
    expect(new Set(client.sent.map((s) => s.runId)).size).toBe(1);
  });

  it("marks failed steps", async () => {
    const client = new Recorder();
    await expect(span("lookup", () => { throw new TypeError("boom"); }, { type: "tool", client })).rejects.toThrow("boom");
    expect(client.sent[0]).toMatchObject({ toolName: "lookup", errorType: "TypeError", errorMessage: "boom" });
  });

  it("sends a capped stack trace for thrown errors", async () => {
    const client = new Recorder();
    const error = new Error("deep");
    error.stack = `Error: deep\n${"    at frame (file.ts:1:1)\n".repeat(1000)}`;
    await expect(span("lookup", () => { throw error; }, { type: "tool", client })).rejects.toThrow("deep");
    expect(client.sent[0].stackTrace).toMatch(/^Error: deep\n {4}at frame/);
    expect(client.sent[0].stackTrace.length).toBe(4000);
  });

  it("redacts secrets that appear in a stack trace", async () => {
    const client = new Recorder();
    const error = new Error("failed with bearer abcdefghijklmnop1234");
    await expect(span("lookup", () => { throw error; }, { type: "tool", client })).rejects.toThrow("failed");
    expect(client.sent[0].stackTrace).toContain("[redacted]");
    expect(client.sent[0].stackTrace).not.toContain("abcdefghijklmnop1234");
  });

  it("keeps concurrent runs apart", async () => {
    const client = new Recorder();
    const run = (tag: number) => span(`root-${tag}`, () => span(`child-${tag}`, () => new Promise((r) => setTimeout(r, 5 * (4 - tag))), { client }), { client, runId: `run-${tag}`, root: true });
    await Promise.all([0, 1, 2, 3].map(run));
    for (const s of client.sent.filter((s) => s.toolName.startsWith("child"))) {
      const tag = s.toolName.split("-")[1];
      expect(s.runId).toBe(`run-${tag}`);
      expect(client.sent.find((r) => r.spanId === s.parentSpanId)?.toolName).toBe(`root-${tag}`);
    }
  });

  it("does not link a step to a parent from a different run", async () => {
    const client = new Recorder();
    await span("outer", () => span("other-run", () => undefined, { client, runId: "run-b" }), { client, runId: "run-a", root: true });
    const other = client.sent.find((s) => s.toolName === "other-run");
    expect(other).toMatchObject({ runId: "run-b" });
    expect(other?.parentSpanId).toBeUndefined();
  });

  it("observe records arguments and result", async () => {
    const client = new Recorder();
    const fetchDoc = observe(async function fetchDoc(url: string) { return { url }; }, { type: "tool", client });
    await fetchDoc("a");
    expect(client.sent[0]).toMatchObject({ toolName: "fetchDoc", spanType: "tool", input: '["a"]', output: '{"url":"a"}' });
  });

  it("redacts secrets and caps payloads", async () => {
    const client = new Recorder();
    const secret = "sk-ant-" + "a".repeat(30);
    await span("call", (step) => { step.setOutput("y".repeat(20_000)); }, { input: { api_key: "hunter2hunter2", auth: `Bearer ${"x".repeat(40)}`, k: secret }, client });
    const sent = client.sent[0]!;
    expect(sent.input).not.toContain("hunter2");
    expect(sent.input).not.toContain(secret);
    expect(sent.input).not.toContain("x".repeat(40));
    expect(sent.output.length).toBeLessThan(10_100);
    expect(sent.output).toContain("truncated");
  });

  describe("outside a step", () => {
    const keys = ["UNCOIL_CURRENT_RUN_ID"] as const;
    const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    afterEach(() => {
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    });
    const clear = () => { for (const k of keys) delete process.env[k]; };

    it("uses the run id passed down from a parent process", () => {
      clear();
      process.env.UNCOIL_CURRENT_RUN_ID = "parent-run";
      expect(currentRunId()).toBe("parent-run");
    });

    it("reports an unknown run when nothing is set", () => {
      clear();
      expect(currentRunId()).toBe("unknown");
    });

    it("has no current span", () => {
      expect(currentSpanId()).toBeUndefined();
    });
  });
});

describe("a clock that is set back", () => {
  it("gives every step the time it really took", async () => {
    const sent: Array<Record<string, any>> = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return new Response("{}"); });
    const realNow = Date.now;
    onTestFinished(() => { Date.now = realNow; vi.unstubAllGlobals(); });
    const client = new UncoilClient({ apiKey: "uncoil_sk_live_eu_test" });
    const setBack = async () => { await new Promise((resolve) => setTimeout(resolve, 30)); Date.now = () => realNow() - 3_600_000; return "ok"; };
    const { search } = traceTools({ search: setBack }, { client });
    await span("book", search, { client });
    Date.now = realNow;
    await client.orchestrate({ policy: { fallbackChain: [], fallbackOn: [], retryPolicy: { maxAttempts: 1, backoffMs: 0 } } as any, model: "m1", input: "q", call: async () => { await setBack(); return { output: "a" } as any; } });
    Date.now = realNow;
    void client.ingest({ runId: "r", spanType: "tool", toolName: "own", latencyMs: -5 } as SpanData);
    await client.flush();
    expect(sent.length).toBeGreaterThanOrEqual(4);
    for (const step of sent) {
      if (step.toolName === "own") expect(step.latencyMs).toBe(0);
      else expect(step.latencyMs, step.toolName ?? step.modelId).toSatisfy((ms: number) => ms >= 25 && ms < 5_000);
    }
  });

  it("does not hold up what waits to be sent", async () => {
    let first = true;
    vi.stubGlobal("fetch", async () => { const status = first ? 429 : 202; first = false; return new Response("{}", { status, headers: { "Retry-After": "0.1" } }); });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const realNow = Date.now;
    onTestFinished(() => { Date.now = realNow; vi.unstubAllGlobals(); vi.restoreAllMocks(); });
    const client = new UncoilClient({ apiKey: "uncoil_sk_live_eu_test" });
    void client.ingest({ runId: "r", spanType: "tool", toolName: "a" } as SpanData);
    await new Promise((resolve) => setTimeout(resolve, 20));
    Date.now = () => realNow() - 3_600_000;
    await expect(client.flush(3_000)).resolves.toBe(true);
  });
});

describe("failed run link", () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  const agent = (config: Record<string, unknown>, fail: boolean) => traceAgent(async () => {
    await span("search_docs", () => { if (fail) throw new Error("404"); }, { type: "tool" });
    return "ok";
  }, { apiKey: "uncoil_sk_live_eu_test", projectId: "proj_1", name: "answer", ...config });
  let bodies: Array<Record<string, unknown>> = [];
  const lines = async (config: Record<string, unknown>, fail = true) => {
    vi.restoreAllMocks();
    bodies = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => { bodies.push(JSON.parse(init.body)); return new Response("{}"); }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await agent(config, fail)().catch(() => {});
    return warn.mock.calls.map((c) => String(c[0]));
  };

  it("prints one line naming the failing step with a link to the run", async () => {
    const printed = await lines({});
    expect(printed).toHaveLength(1);
    const runId = bodies.find((b) => b.spanType === "error")?.runId;
    expect(printed[0]).toBe(`Uncoil: run failed at step "search_docs" -> https://eu.cloud.uncoil.dev/dashboard/proj_1/tracing/${runId}`);
  });

  it("prints nothing for a passing run, in production, or when switched off", async () => {
    expect(await lines({}, false)).toEqual([]);
    expect(await lines({ failureLinks: false })).toEqual([]);
    expect(await lines({ environment: "production" })).toEqual([]);
    vi.stubEnv("NODE_ENV", "production");
    expect(await lines({})).toEqual([]);
  });

  it("prints the run link after a passing run only in an interactive terminal", async () => {
    const original = process.stderr.isTTY;
    const tty = (value: boolean) => { process.stderr.isTTY = value; };
    onTestFinished(() => { process.stderr.isTTY = original; });
    tty(false);
    expect(await lines({}, false)).toEqual([]);
    tty(true);
    const printed = await lines({}, false);
    const runId = bodies.find((b) => b.spanType === "run_end")?.runId;
    expect(printed).toEqual([`Uncoil: run done -> https://eu.cloud.uncoil.dev/dashboard/proj_1/tracing/${runId}`]);
    expect(await lines({ failureLinks: false }, false)).toEqual([]);
    vi.stubEnv("UNCOIL_RUN_LINKS", "0");
    expect(await lines({}, false)).toEqual([]);
  });
});

describe("the reason of a failure", () => {
  it("keeps the code in the cause of a failed fetch", () => {
    const error = new TypeError("fetch failed", { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) });
    expect(withErrorCode({}, error)).toEqual({ errorCode: "ECONNREFUSED" });
  });

  it("is read from a thrown plain object with a message", async () => {
    const client = new Recorder();
    const thrown = { message: "quota used up", code: 42 };
    await expect(span("search", () => { throw thrown; }, { client })).rejects.toBe(thrown);
    expect(client.sent[0]).toMatchObject({ errorMessage: "quota used up", output: "quota used up" });
  });
});

describe("the app's own error", () => {
  const revoked = () => { const { proxy, revoke } = Proxy.revocable(new Error("gone"), {}); revoke(); return proxy; };
  const broken = (field: string) => Object.defineProperty(new Error("the real reason"), field, { get() { throw new Error("getter"); } });
  const errors: Record<string, () => unknown> = {
    "a message that cannot be read": () => broken("message"),
    "a status that cannot be read": () => broken("status"),
    "no text form": () => Object.create(null),
    "a revoked proxy": revoked,
    "a very long secret in its message": () => new Error(`{"token":"${"x".repeat(6_000_000)}"}`),
  };
  const wrap: Record<string, (fn: () => Promise<never>) => () => Promise<unknown>> = {
    traceAgent: (fn) => traceAgent(fn, { apiKey: "uncoil_sk_live_eu_test", name: "step", guard: "safe" }),
    observe: (fn) => observe(fn, { name: "step", client: new UncoilClient({ apiKey: "uncoil_sk_live_eu_test" }) }),
    traceTools: (fn) => traceTools({ step: fn }, { client: new UncoilClient({ apiKey: "uncoil_sk_live_eu_test" }) }).step,
  };
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const cases = Object.keys(wrap).flatMap((how) => Object.keys(errors).map((what) => [how, what]));
  it.each(cases)("comes out of %s as it is with %s, and the failed step is recorded", async (how, what) => {
    const sent: Array<Record<string, any>> = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return new Response("{}"); });
    vi.spyOn(console, "warn").mockImplementation(() => { throw new Error("console.warn is not allowed in this test suite"); });
    const thrown = errors[what]();
    let caught: unknown;
    await wrap[how](async () => { throw thrown; })().catch((error) => { caught = error; });
    expect(caught === thrown).toBe(true); // `toBe` would print the value, which cannot be read
    await vi.waitFor(() => expect(sent.filter((step) => step.toolName === "step" && step.errorType)).not.toEqual([]));
  });
});
