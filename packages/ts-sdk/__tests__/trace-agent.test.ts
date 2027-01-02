import { describe, it, expect, afterEach, vi } from "vitest";
import { currentGuard, currentRunId, flush, span, traceAgent, llmCall, GuardStopError } from "../src/index";

// These tests look at text that is only sent with this setting on. all-text.test.ts covers the default.
process.env.UNCOIL_CAPTURE_ALL_TEXT = "true";

const apiKey = "uncoil_sk_live_eu_test";

afterEach(() => { vi.unstubAllGlobals(); });

/** Capture every span the SDK POSTs; traceAgent builds its own client, so fetch is the seam. */
function recordFetch() {
  const sent: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return new Response("{}"); });
  return sent;
}

describe("traceAgent", () => {
  it("runs the agent on Node 18, which has no global crypto", async () => {
    const sent = recordFetch();
    vi.stubGlobal("crypto", undefined);
    await expect(traceAgent(async () => span("search", () => "doc", { type: "tool" }), { apiKey })()).resolves.toBe("doc");
    await flush();
    expect(new Set(sent.map((s) => s.runId)).size).toBe(1);
  });

  it("gives each call a new run that its steps share and hang from", async () => {
    const sent = recordFetch();
    const agent = traceAgent(async function answer() {
      await span("search", () => "doc", { type: "tool" });
      await span("chat", () => "reply", { type: "llm" });
    }, { apiKey });
    await agent();
    await agent();

    const roots = sent.filter((s) => s.toolName === "answer");
    expect(roots).toHaveLength(2);
    expect(roots[0]!.runId).not.toBe(roots[1]!.runId);
    for (const root of roots) {
      const steps = sent.filter((s) => s.runId === root.runId && s !== root);
      expect(steps.map((s) => s.toolName).sort()).toEqual(["chat", "search"]);
      for (const step of steps) expect(step.parentSpanId).toBe(root.spanId);
    }
  });

  it("keeps `this` for a wrapped class method, also one that streams", async () => {
    const sent = recordFetch();
    class Agent {
      model = "small";
      async run(question: string) { return `${this.model}: ${question}`; }
      async *stream() { yield this.model; }
    }
    const agent = new Agent();
    agent.run = traceAgent(agent.run, { apiKey, name: "run" });
    agent.stream = traceAgent(agent.stream, { apiKey, name: "stream" });
    await expect(agent.run("hi")).resolves.toBe("small: hi");
    const items: string[] = [];
    for await (const item of agent.stream()) items.push(item);
    expect(items).toEqual(["small"]);
    expect(sent.map((s) => [s.toolName, s.spanType])).toEqual([["run", "run_end"], ["stream", "run_end"]]);
  });

  it("sends the root as run_end with the agent step type when the call resolves", async () => {
    const sent = recordFetch();
    await expect(traceAgent(async () => "done", { apiKey, name: "helper" })()).resolves.toBe("done");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ toolName: "helper", spanType: "run_end", output: "done", metadata: { stepType: "agent" } });
    expect(sent[0]!.parentSpanId).toBeUndefined();
  });

  it("records the call arguments as the root input, like observe does", async () => {
    const sent = recordFetch();
    await traceAgent(async (question: string) => `answer to ${question}`, { apiKey, name: "support" })("How many days?");
    expect(sent[0]).toMatchObject({ toolName: "support" });
    // The root payload may carry the input already serialized; either way it holds the call's arguments.
    const input = sent[0]!.input;
    expect(typeof input === "string" ? JSON.parse(input) : input).toEqual(["How many days?"]);
  });

  it("sends the root as error with the error name and message and rethrows", async () => {
    const sent = recordFetch();
    const error = new TypeError("bad input");
    await expect(traceAgent(async () => { throw error; }, { apiKey, name: "helper" })()).rejects.toBe(error);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ toolName: "helper", spanType: "error", errorType: "TypeError", errorMessage: "bad input", metadata: { stepType: "agent" } });
  });

  it("types the run and tool step errors by class when the class sets no name", async () => {
    const sent = recordFetch();
    class RateLimitError extends Error {}
    await expect(traceAgent(async () => span("search", () => { throw new RateLimitError("slow down"); }, { type: "tool" }), { apiKey, name: "helper" })()).rejects.toBeInstanceOf(RateLimitError);
    expect(sent.map((s) => [s.toolName, s.errorType])).toEqual([["search", "RateLimitError"], ["helper", "RateLimitError"]]);
  });

  it("names the root from config.name, then the function name, then agent", async () => {
    const sent = recordFetch();
    await traceAgent(async function research() {}, { apiKey, name: "custom" })();
    await traceAgent(async function research() {}, { apiKey })();
    await traceAgent(async () => {}, { apiKey })();
    expect(sent.map((s) => s.toolName)).toEqual(["custom", "research", "agent"]);
  });

  it("does not label a step in another run with the enclosing trace's name", async () => {
    const sent = recordFetch();
    await traceAgent(async function outer() {
      await span("elsewhere", async () => {}, { runId: "other-run" });
    }, { apiKey })();
    const other = sent.find((s) => s.toolName === "elsewhere")!;
    expect(other.runId).toBe("other-run");
    expect(other.traceName).toBeUndefined();
    expect(sent.find((s) => s.toolName === "outer")!.traceName).toBe("outer");
  });

  it("does not hang a recorded call from another run under the active step", async () => {
    const sent = recordFetch();
    await traceAgent(async function outer() {
      await span("step", async () => { llmCall({ runId: "other-run", toolName: "foreign" }); });
      await new Promise((resolve) => setTimeout(resolve, 5));
    }, { apiKey })();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const foreign = sent.find((s) => s.toolName === "foreign")!;
    expect(foreign.runId).toBe("other-run");
    expect(foreign.parentSpanId).toBeUndefined();
  });
});

describe("traceAgent failedWhen", () => {
  type Refund = { status: "ok" | "failed"; error?: string };
  const refund = async (result: Refund) => result;

  it("records a returned failure as a failed run and gives the caller the same result", async () => {
    const sent = recordFetch();
    const failed: Refund = { status: "failed", error: "Order 404 not found" };
    const agent = traceAgent(refund, { apiKey, name: "refund", failedWhen: (r) => r.status === "failed" && r.error });
    await expect(agent(failed)).resolves.toBe(failed);
    await agent({ status: "ok" });
    expect(sent.map((s) => s.spanType)).toEqual(["error", "run_end"]);
    expect(sent[0]).toMatchObject({ errorType: "AgentFailed", errorMessage: "Order 404 not found" });
    expect(String(JSON.stringify(sent[0]!.output))).toContain("failed");
    expect(sent[0]!.stackTrace).toBeUndefined();
    expect(sent[1]!.errorMessage).toBeUndefined();
  });

  it("takes true or an Error as the answer", async () => {
    const sent = recordFetch();
    await traceAgent(refund, { apiKey, failedWhen: () => true })({ status: "failed" });
    await traceAgent(refund, { apiKey, failedWhen: () => new TypeError("bad order") })({ status: "failed" });
    expect(sent.map((s) => [s.spanType, s.errorType, s.errorMessage])).toEqual([
      ["error", "AgentFailed", "The agent reported that it failed."], ["error", "TypeError", "bad order"]]);
  });

  it("marks only the inner agent when the outer one goes on", async () => {
    const sent = recordFetch();
    const inner = traceAgent(refund, { apiKey, name: "inner", failedWhen: (r) => r.status === "failed" });
    await traceAgent(async () => { await inner({ status: "failed" }); return "done"; }, { apiKey, name: "outer" })();
    expect(sent.map((s) => [s.toolName, s.spanType, s.errorType])).toEqual([["inner", "agent", "AgentFailed"], ["outer", "run_end", undefined]]);
  });

  it("never breaks the agent when the check throws, is async or meets a stream", async () => {
    const sent = recordFetch();
    const codes: string[] = [];
    const onError = (error: { code: string }) => { codes.push(error.code); };
    const ok: Refund = { status: "ok" };
    await expect(traceAgent(refund, { apiKey, onError, failedWhen: () => { throw new Error("oops"); } })(ok)).resolves.toBe(ok);
    await expect(traceAgent(refund, { apiKey, onError, failedWhen: (async () => false) as never })(ok)).resolves.toBe(ok);
    const stream = traceAgent(async function* () { yield 1; }, { apiKey, onError, failedWhen: () => true });
    const items: number[] = [];
    for await (const item of stream()) items.push(item);
    const returned = await traceAgent(async () => (async function* () { yield 2; })(), { apiKey, onError, failedWhen: () => true })();
    for await (const item of returned) items.push(item);
    expect(items).toEqual([1, 2]);
    expect(sent.map((s) => s.spanType)).toEqual(["run_end", "run_end", "run_end", "run_end"]);
    expect(codes).toEqual(["bad_failed_when", "bad_failed_when", "failed_when_stream", "failed_when_stream"]);
  });
});

describe("traceAgent maxSteps", () => {
  it("records a loop_aborted span and fails the run when the step budget is spent", async () => {
    const sent = recordFetch();
    let ran = 0;
    const agent = traceAgent(async function looper() {
      for (let i = 0; i < 10; i++) await span("tick", () => { ran++; }, { type: "tool" });
    }, { apiKey, maxSteps: 3 });
    await expect(agent()).rejects.toMatchObject({ name: "StepLimitError", maxSteps: 3 });

    expect(ran).toBe(3);
    const aborted = sent.find((s) => s.toolName === "loop_aborted")!;
    const root = sent.find((s) => s.toolName === "looper")!;
    expect(aborted).toMatchObject({ spanType: "error", metadata: { reason: "loop_aborted", maxSteps: 3, attemptedStep: "tick" }, parentSpanId: root.spanId });
    expect(root).toMatchObject({ spanType: "error", errorType: "StepLimitError" });
  });

  it("leaves runs alone when under the limit or when no limit is set", async () => {
    const sent = recordFetch();
    await traceAgent(async () => { await span("a", () => 1); await span("b", () => 2); }, { apiKey, maxSteps: 2 })();
    await traceAgent(async () => { for (let i = 0; i < 20; i++) await span("c", () => i); }, { apiKey })();
    expect(sent.some((s) => s.toolName === "loop_aborted")).toBe(false);
  });
});

describe("traceAgent with an async generator", () => {
  const steps = async function* answer(name = "x") {
    await span(`${name}-model`, () => "reply", { type: "llm" });
    yield `${name}1`;
    await span(`${name}-search`, () => "doc", { type: "tool" });
    yield `${name}2`;
    return "end";
  };
  /** Check that everything sent is one run with these steps under one root, and return the root. */
  const oneRun = (sent: Array<Record<string, unknown>>, names: string[]) => {
    const root = sent[sent.length - 1]!;
    expect(sent.map((s) => s.toolName)).toEqual([...names, "answer"]);
    expect(new Set(sent.map((s) => s.runId)).size).toBe(1);
    for (const step of sent.slice(0, -1)) expect(step.parentSpanId).toBe(root.spanId);
    return root;
  };

  it("is one run for the whole stream", async () => {
    const sent = recordFetch();
    const seen: string[] = [];
    for await (const item of traceAgent(steps, { apiKey })()) {
      seen.push(item);
      expect(currentRunId()).toBe("unknown");
    }
    expect(seen).toEqual(["x1", "x2"]);
    expect(oneRun(sent, ["x-model", "x-search"])).toMatchObject({ spanType: "run_end", output: '["x1","x2"]' });
  });

  it("ends the run when the reader stops early", async () => {
    const sent = recordFetch();
    for await (const _ of traceAgent(steps, { apiKey })()) break;
    expect(oneRun(sent, ["x-model"])).toMatchObject({ spanType: "run_end", output: '["x1"]', metadata: { cancelled: true } });
  });

  it("fails the run when a tool breaks halfway, and rethrows the same error", async () => {
    const sent = recordFetch();
    const error = new TypeError("search is down");
    const agent = traceAgent(async function* answer() {
      yield 1;
      await span("search", () => { throw error; }, { type: "tool" });
    }, { apiKey })();
    await agent.next();
    await expect(agent.next()).rejects.toBe(error);
    expect(oneRun(sent, ["search"])).toMatchObject({ spanType: "error", errorMessage: "search is down" });
  });

  it("keeps two streams read in turns apart", async () => {
    const sent = recordFetch();
    const agent = traceAgent(steps, { apiKey });
    const [a, b] = [agent("a"), agent("b")];
    for (let i = 0; i < 3; i++) { await a.next(); await b.next(); }
    const runs = [...new Set(sent.map((s) => s.runId))].map((id) => sent.filter((s) => s.runId === id).map((s) => s.toolName));
    expect(runs).toEqual([["a-model", "a-search", "answer"], ["b-model", "b-search", "answer"]]);
  });

  it("passes next, throw, return and the return value through like the plain generator", async () => {
    recordFetch();
    const plain = async function* answer(): AsyncGenerator<string, string, string> {
      const got = yield "start";
      try { yield got; } catch (error) { yield `caught ${error}`; }
      try { yield "last"; } finally { yield "cleanup"; }
      return "end";
    };
    const drive = async (g: AsyncGenerator<string, string, string>) =>
      [await g.next(), await g.next("hi"), await g.throw("k"), await g.next(), await g.return("left"), await g.next(), await g.next()];
    const traced = traceAgent(plain, { apiKey });
    expect(await drive(traced())).toEqual(await drive(plain()));
    // Several reads asked for at once are answered in order.
    const queued = traced();
    expect(await Promise.all([queued.next(), queued.next("two")])).toEqual([{ value: "start", done: false }, { value: "two", done: false }]);
    await queued.return("");
  });

  it("records nothing for a stream that is closed before it is read", async () => {
    const sent = recordFetch();
    await traceAgent(steps, { apiKey })().return("end");
    expect(sent).toEqual([]);
  });

  it("applies the guard to the whole stream", async () => {
    const sent = recordFetch();
    const agent = traceAgent(steps, { apiKey, guard: { maxSteps: 1 } })();
    await agent.next();
    await expect(agent.next()).rejects.toBeInstanceOf(GuardStopError);
    expect(sent[sent.length - 1]).toMatchObject({ toolName: "answer", spanType: "error", errorType: "GuardStopError" });
  });
});

describe("traceAgent with a streamed Response", () => {
  const encode = (text: string) => new TextEncoder().encode(text);
  /** A chat route: it answers at once, then runs a model and a tool while the body is read. */
  const chat = async function chat(name = "x") {
    let part = 0;
    return new Response(new ReadableStream({
      async pull(controller) {
        part++;
        if (part === 1) { await span(`${name}-model`, () => "reply", { type: "llm" }); controller.enqueue(encode(`${name}1 `)); }
        else if (part === 2) { await span(`${name}-search`, () => "doc", { type: "tool" }); controller.enqueue(encode(`${name}2`)); }
        else controller.close();
      },
    }, { highWaterMark: 0 }), { headers: { "Content-Type": "text/event-stream" } });
  };
  const oneRun = (sent: Array<Record<string, unknown>>, names: string[]) => {
    const root = sent[sent.length - 1]!;
    expect(sent.map((s) => s.toolName)).toEqual([...names, "chat"]);
    expect(new Set(sent.map((s) => s.runId)).size).toBe(1);
    for (const step of sent.slice(0, -1)) expect(step.parentSpanId).toBe(root.spanId);
    return root;
  };

  it("is one run until the body ends, with the answer as its output", async () => {
    const sent = recordFetch();
    const response = await traceAgent(chat, { apiKey })();
    expect(sent).toEqual([]);
    expect(await response.text()).toBe("x1 x2");
    expect(oneRun(sent, ["x-model", "x-search"])).toMatchObject({ spanType: "run_end", output: "x1 x2" });
    expect(currentRunId()).toBe("unknown");
  });

  it("hands over the same status, headers and bytes", async () => {
    recordFetch();
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    const make = async () => {
      const headers = new Headers({ "Content-Type": "audio/mpeg", "X-Trace": "1" });
      headers.append("Set-Cookie", "a=1; Expires=Wed, 21 Oct 2026 07:28:00 GMT");
      headers.append("Set-Cookie", "b=2");
      return new Response(new Blob([bytes]).stream(), { status: 207, statusText: "Some", headers });
    };
    const read = async (r: Response) => ({ status: r.status, text: r.statusText, headers: [...r.headers], cookies: r.headers.getSetCookie(), bytes: [...new Uint8Array(await r.arrayBuffer())] });
    expect(await read(await traceAgent(make, { apiKey })())).toEqual(await read(await make()));
  });

  it("records the size of a body that is not text", async () => {
    const sent = recordFetch();
    const agent = traceAgent(async function chat() { return new Response(new ReadableStream({ start: (c) => { c.enqueue(new Uint8Array([0, 255, 1])); c.close(); } }), { headers: { "Content-Type": "audio/mpeg" } }); }, { apiKey });
    await (await agent()).arrayBuffer();
    expect(oneRun(sent, [])).toMatchObject({ output: "[audio/mpeg, 3 bytes]" });
  });

  it("passes each chunk on as it arrives and asks for no more than the reader does", async () => {
    recordFetch();
    let pulls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const agent = traceAgent(async () => new Response(new ReadableStream({
      async pull(controller) {
        pulls++;
        if (pulls === 2) await gate;
        controller.enqueue(encode(String(pulls)));
      },
    }, { highWaterMark: 0 })), { apiKey });
    const reader = (await agent()).body!.getReader();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(pulls).toBe(0);
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("1");
    const second = reader.read();
    release();
    expect(new TextDecoder().decode((await second).value)).toBe("2");
    expect(pulls).toBe(2);
    await reader.cancel();
  });

  it("fails the run when the stream breaks, and gives the reader the same error", async () => {
    const sent = recordFetch();
    const error = new TypeError("search is down");
    const agent = traceAgent(async function chat() {
      return new Response(new ReadableStream({ pull: () => span("search", () => { throw error; }, { type: "tool" }) }, { highWaterMark: 0 }));
    }, { apiKey });
    await expect((await agent()).body!.getReader().read()).rejects.toBe(error);
    expect(oneRun(sent, ["search"])).toMatchObject({ spanType: "error", errorType: "TypeError", errorMessage: "search is down" });
  });

  it("cancels the work behind it when the reader leaves, also while a chunk is awaited", async () => {
    const sent = recordFetch();
    const cancelled = vi.fn();
    const agent = traceAgent(async function chat() {
      let first = true;
      return new Response(new ReadableStream({
        pull: (controller) => { if (!first) return new Promise(() => {}); first = false; controller.enqueue(encode("part")); },
        cancel: cancelled,
      }));
    }, { apiKey });
    const reader = (await agent()).body!.getReader();
    await reader.read();
    const waiting = reader.read();
    await reader.cancel("tab closed");
    expect(await waiting).toEqual({ value: undefined, done: true });
    expect(cancelled).toHaveBeenCalledExactlyOnceWith("tab closed");
    expect(oneRun(sent, [])).toMatchObject({ spanType: "run_end", output: "part", metadata: { cancelled: true } });
  });

  it("does not fail the run when the request it answers was aborted", async () => {
    const sent = recordFetch();
    const tab = new AbortController();
    const agent = traceAgent(async function chat(_request: unknown, signal: AbortSignal) {
      return new Response(new ReadableStream({
        start: (controller) => signal.addEventListener("abort", () => controller.error(signal.reason)),
      }));
    }, { apiKey });
    const open = await Promise.all([
      agent(new Request("http://localhost/chat", { signal: tab.signal }), tab.signal), agent({ signal: tab.signal }, tab.signal), agent("hi", tab.signal),
    ]);
    const readings = Promise.allSettled(open.map((response) => response.text()));
    tab.abort();
    for (const reading of await readings) expect(reading).toMatchObject({ status: "rejected", reason: { name: "AbortError" } });
    expect(sent.map((s) => [s.spanType, (s.metadata as { cancelled?: boolean }).cancelled])).toEqual(Array(3).fill(["run_end", true]));
    // A timeout is a failure, not a reader that left.
    const timeout = new AbortController();
    const late = (await agent("hi", timeout.signal)).text();
    timeout.abort(new DOMException("too slow", "TimeoutError"));
    await expect(late).rejects.toMatchObject({ name: "TimeoutError" });
    expect(sent[3]).toMatchObject({ spanType: "error", errorMessage: "too slow" });
  });

  it("keeps two answers read in turns apart", async () => {
    const sent = recordFetch();
    const agent = traceAgent(chat, { apiKey });
    const [a, b] = (await Promise.all([agent("a"), agent("b")])).map((r) => r.body!.getReader());
    for (let i = 0; i < 3; i++) { await a!.read(); await b!.read(); }
    const runs = [...new Set(sent.map((s) => s.runId))].map((id) => sent.filter((s) => s.runId === id).map((s) => s.toolName));
    expect(runs).toEqual([["a-model", "a-search", "chat"], ["b-model", "b-search", "chat"]]);
  });

  it("keeps the class of a framework's own Response", async () => {
    recordFetch();
    const words = (list: string[]) => new ReadableStream({ start: (c) => { c.enqueue(encode(list.join(" "))); c.close(); } });
    class RouteResponse extends Response { mark() { return "ok"; } }
    class Odd extends Response { constructor(list: string[]) { super(words(list)); } }
    const route = await traceAgent(async () => new RouteResponse(words(["hi"]), { status: 201 }), { apiKey })();
    expect([route.mark(), route.status, await route.text()]).toEqual(["ok", 201, "hi"]);
    expect(await (await traceAgent(async () => new Odd(["a", "b"]), { apiKey })()).text()).toBe("a b");
  });

  it("ends at once, with the response untouched, when there is nothing to stream", async () => {
    const sent = recordFetch();
    const used = new Response("read");
    await used.text();
    const whole = [
      new Response(null, { status: 204 }), Response.redirect("http://localhost/"), Response.json({ ok: true }), used,
      new Response("text"), new Response("<p>hi</p>", { headers: { "Content-Type": "text/html" } }), new Response(new Uint8Array(3)),
      new Response(new Blob(["blob"])), new Response(new URLSearchParams("a=1")), new Response("{}", { headers: { "Content-Type": "application/problem+json" } }),
    ];
    for (const [i, response] of whole.entries()) {
      expect(await traceAgent(async () => response, { apiKey })()).toBe(response);
      expect(sent[i]).toMatchObject({ spanType: "run_end" });
    }
    expect(await whole[4]!.text()).toBe("text");
    expect(sent).toHaveLength(whole.length);
  });

  it("sends the end of the run before the body ends when the route flushed before it returned", async () => {
    const arrived: unknown[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      await new Promise((resolve) => setTimeout(resolve, 40));
      arrived.push(JSON.parse(init.body).spanType);
      return new Response("{}");
    });
    const route = async (early: boolean) => {
      const response = await traceAgent(chat, { apiKey })();
      if (early) await flush();
      return response.text();
    };
    expect(await route(true)).toBe("x1 x2");
    expect(arrived[arrived.length - 1]).toBe("run_end");
    arrived.length = 0;
    await route(false);
    expect(arrived).not.toContain("run_end"); // without an early flush the reader never waits for the network
    await flush();
    expect(arrived).toContain("run_end");
  });

  it("does not hold the end of the body for long when Uncoil hangs", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      vi.stubGlobal("fetch", () => new Promise(() => {}));
      const response = await traceAgent(chat, { apiKey })();
      void flush();
      const text = response.text();
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await text).toBe("x1 x2");
    } finally { vi.useRealTimers(); }
  });

  it("is cancelled, not failed, when the agent's stream breaks just before the body is cancelled", async () => {
    const sent = recordFetch();
    const tab = new AbortController();
    const agent = traceAgent(async function chat(_messages: string[], signal: AbortSignal) {
      return new Response(new ReadableStream({
        start: (controller) => signal.addEventListener("abort", () => controller.error(signal.reason)),
      }));
    }, { apiKey });
    const reader = (await agent([], tab.signal)).body!.getReader();
    const reading = reader.read().catch(() => {});
    tab.abort();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    await reader.cancel().catch(() => {}); // rejects like the plain stream, which is already broken
    await reading;
    expect(oneRun(sent, [])).toMatchObject({ spanType: "run_end", metadata: { cancelled: true } });
  });
});

describe("a traced agent called inside another one", () => {
  const closing = (sent: Array<Record<string, any>>) => sent.filter((s) => s.spanType === "run_end" || s.spanType === "error");
  const named = (sent: Array<Record<string, any>>, name: string) => sent.filter((s) => s.toolName === name);
  const child = (config = {}) => traceAgent(async function child(name: string) {
    await llmCall({ modelId: name, costUsd: 0.02 });
    return name;
  }, { apiKey, ...config });

  it("is a step of the outer run, with its own steps below it and the run's name, session and user", async () => {
    const sent = recordFetch() as Array<Record<string, any>>;
    const middle = traceAgent(async function middle(name: string) { return child({ endUserId: "u1" })(name); }, { apiKey, tags: ["mid"] });
    const outer = traceAgent(async function outer() { return Promise.all([middle("a"), middle("b")]); }, { apiKey, sessionId: "s1", endUserId: "u1", environment: "prod" });
    expect(await outer()).toEqual(["a", "b"]);

    const [root] = named(sent, "outer");
    expect(sent).toHaveLength(7);
    expect(closing(sent)).toEqual([root]);
    for (const s of sent) expect(s).toMatchObject({ runId: root!.runId, traceName: "outer", sessionId: "s1", endUserId: "u1", environment: "prod" });
    for (const name of ["a", "b"]) {
      const inner = named(sent, "child").find((s) => s.output === name)!;
      const above = named(sent, "middle").find((s) => s.output === name)!;
      expect(sent.find((s) => s.modelId === name)!.parentSpanId).toBe(inner.spanId);
      expect(inner).toMatchObject({ spanType: "agent", parentSpanId: above.spanId, costUsd: 0 });
      expect(above).toMatchObject({ spanType: "agent", parentSpanId: root!.spanId, tags: ["mid"] });
    }
    expect(sent.reduce((sum, s) => sum + s.costUsd, 0)).toBeCloseTo(0.04);
  });

  it("stays a run of its own with separateRun, another key, or once the outer agent has ended", async () => {
    const sent = recordFetch() as Array<Record<string, any>>;
    let later!: Promise<unknown>;
    let release!: () => void;
    const ended = new Promise<void>((resolve) => { release = resolve; });
    await traceAgent(async function outer() {
      await child({ separateRun: true })("batch");
      await child({ apiKey: "uncoil_sk_live_eu_other" })("other key");
      later = ended.then(() => child()("later"));
    }, { apiKey, sessionId: "s1" })();
    release();
    await later;
    expect(new Set(sent.map((s) => s.runId)).size).toBe(4);
    expect(named(sent, "child")).toHaveLength(3);
    for (const root of named(sent, "child")) {
      expect(root).toMatchObject({ spanType: "run_end" });
      expect(root).not.toHaveProperty("parentSpanId");
      expect(root).not.toHaveProperty("sessionId");
    }
  });

  it("stays a run of its own when it names a session or user that is not the run's", async () => {
    const sent = recordFetch() as Array<Record<string, any>>;
    const jobs = async () => { for (const endUserId of ["u1", "u2"]) await child({ endUserId, sessionId: "s1" })(endUserId); };
    await traceAgent(jobs, { apiKey, name: "outer" })();
    expect(named(sent, "child").map((s) => [s.spanType, s.endUserId])).toEqual([["run_end", "u1"], ["run_end", "u2"]]);
    expect(new Set(sent.map((s) => s.runId)).size).toBe(3);
    sent.length = 0;
    await traceAgent(jobs, { apiKey, name: "outer", endUserId: "u1", sessionId: "s1" })();
    expect(named(sent, "child").map((s) => [s.spanType, s.endUserId])).toEqual([["agent", "u1"], ["run_end", "u2"]]);
    expect(new Set(sent.map((s) => s.runId)).size).toBe(2);
  });

  it.each([{ maxSteps: 2 }, { guard: { maxCostUsd: 0.01 } }, { guard: { maxDurationMs: 30 } }])("is let go by the limits of an outer agent that has ended (%j)", async (limits) => {
    const sent = recordFetch() as Array<Record<string, any>>;
    let release!: () => void;
    const ended = new Promise<void>((resolve) => { release = resolve; });
    const work = (i: number) => span("work", (step) => { step.set({ costUsd: 0.01 }); }, { type: "llm", input: i });
    const job = traceAgent(async function job() { await work(0); await ended; for (let i = 1; i < 4; i++) await work(i); return "done"; }, { apiKey });
    let running!: Promise<string>;
    await traceAgent(async function outer() { running = job(); await new Promise((r) => setTimeout(r, 5)); }, { apiKey, ...limits })();
    await new Promise((r) => setTimeout(r, 40));
    release();
    expect(await running).toBe("done");
    expect(named(sent, "work")).toHaveLength(4);
    expect(closing(sent)).toEqual(named(sent, "outer"));
    expect(named(sent, "outer")[0]!.spanType).toBe("run_end");
  });

  it.each([{ maxSteps: 2 }, { guard: { maxSteps: 2 } }])("leaves an agent's own unfinished work under its limits after it has ended (%j)", async (limits) => {
    recordFetch();
    let release!: () => void;
    const ended = new Promise<void>((resolve) => { release = resolve; });
    let done = 0, left!: Promise<void>;
    await traceAgent(async function outer() {
      left = (async () => { await ended; for (let i = 0; i < 4; i++) { await span("work", () => i, { input: i }); done += 1; } })();
    }, { apiKey, ...limits })();
    release();
    await expect(left).rejects.toThrow();
    expect(done).toBe(2);
  });

  it("does not use up the guard of an outer agent that has ended", async () => {
    const sent = recordFetch() as Array<Record<string, any>>;
    const inner = traceAgent(async function inner() {
      await new Promise((r) => setTimeout(r, 5));
      for (let i = 0; i < 5; i++) await span("work", (step) => { step.set({ costUsd: 1 }); }, { type: "llm", input: i });
    }, { apiKey });
    let left!: Promise<string>;
    await traceAgent(async function outer() { left = (async () => { await inner(); return span("last", () => "last"); })(); }, { apiKey, guard: { maxSteps: 3, maxCostUsd: 2 } })();
    await expect(left).resolves.toBe("last");
    expect(named(sent, "work")).toHaveLength(5);
  });

  it("reaches the outer guard once when its own guard stops it at the end, and gives its tags to no other agent", async () => {
    const sent = recordFetch() as Array<Record<string, any>>;
    const stopped = traceAgent(async function stopped() { currentGuard()!.kill("enough"); return "ignored the stop"; }, { apiKey, guard: { maxSteps: 1 } });
    const last = traceAgent(async function last() { return 1; }, { apiKey });
    const middle = traceAgent(async function middle() { return last(); }, { apiKey, tags: ["middle"] });
    const trail = await traceAgent(async function outer() {
      await expect(stopped()).rejects.toThrow();
      currentGuard()!.kill("done");
    }, { apiKey, guard: { maxSteps: 9 } })().catch((stop) => stop.receipt.trail);
    expect(trail).toMatchObject([{ name: "stopped" }]);
    await traceAgent(async function run() { await middle(); }, { apiKey, tags: ["run"] })();
    expect(["run", "middle", "last"].map((name) => named(sent, name)[0]!.tags)).toEqual([["run"], ["middle"], ["run"]]);
  });

  it("does not end or fail the run when it fails or reaches its own step limit and the outer agent goes on", async () => {
    const sent = recordFetch() as Array<Record<string, any>>;
    const limited = traceAgent(async function limited() { await span("a", () => 1); await span("b", () => 2); }, { apiKey, maxSteps: 1 });
    const broken = traceAgent(async function broken() { throw new TypeError("no answer"); }, { apiKey });
    await traceAgent(async function outer() {
      await limited().catch(() => {});
      await broken().catch(() => {});
      await span("c", () => 3);
    }, { apiKey, maxSteps: 5 })();
    expect(closing(sent)).toEqual(named(sent, "outer"));
    expect(named(sent, "outer")[0]!.spanType).toBe("run_end");
    expect(named(sent, "limited")[0]).toMatchObject({ spanType: "agent", errorType: "StepLimitError" });
    expect(named(sent, "loop_aborted")[0]).toMatchObject({ spanType: "tool", metadata: { maxSteps: 1 } });
    expect(named(sent, "broken")[0]).toMatchObject({ spanType: "agent", errorType: "TypeError", errorMessage: "no answer" });
  });

  it("counts its steps toward the outer step limit, which ends the run", async () => {
    const sent = recordFetch() as Array<Record<string, any>>;
    const inner = traceAgent(async function inner() { for (let i = 0; i < 9; i++) await span("tick", () => i); }, { apiKey, maxSteps: 8 });
    await expect(traceAgent(async function outer() { await inner(); }, { apiKey, maxSteps: 3 })()).rejects.toMatchObject({ maxSteps: 3 });
    expect(named(sent, "tick")).toHaveLength(2);
    expect(closing(sent).map((s) => s.toolName)).toEqual(["loop_aborted", "outer"]);
  });

  it("keeps its own privacy setting, and is kept or dropped with the outer run", async () => {
    const sent = recordFetch() as Array<Record<string, any>>;
    const outer = (sampleRate: number) => traceAgent(async function outer() { return child({ captureContent: false, sampleRate: 0 })("private"); }, { apiKey, sampleRate })();
    await outer(0);
    expect(sent).toEqual([]);
    await outer(1);
    expect(sent).toHaveLength(3);
    expect(named(sent, "child")[0]!.output).toBe("");
    expect(named(sent, "outer")[0]!.output).toBe("private");
  });

  it("streams inside the outer run", async () => {
    const sent = recordFetch() as Array<Record<string, any>>;
    const stream = traceAgent(async function* stream() { yield await span("one", () => 1); yield await span("two", () => 2); }, { apiKey });
    await traceAgent(async function outer() { for await (const _ of stream()) await span("read", () => 0); }, { apiKey })();
    const [root] = named(sent, "outer");
    const [step] = named(sent, "stream");
    expect(new Set(sent.map((s) => s.runId)).size).toBe(1);
    expect(step).toMatchObject({ spanType: "agent", parentSpanId: root!.spanId, output: "[1,2]" });
    expect([...named(sent, "one"), ...named(sent, "two")].map((s) => s.parentSpanId)).toEqual([step!.spanId, step!.spanId]);
    expect(named(sent, "read").map((s) => s.parentSpanId)).toEqual([root!.spanId, root!.spanId]);
  });

  it("does not take a worker that calls the same agent for a loop", async () => {
    let calls = 0;
    const job = traceAgent(async () => { calls += 1; await span("chat", () => `answer ${calls}`, { type: "llm", input: calls }); }, { apiKey, name: "job" });
    const worker = traceAgent(async () => { for (let i = 0; i < 8; i++) await job(); return currentGuard(); }, { apiKey, name: "worker", guard: { maxCostUsd: 5 } });
    const guard = await worker();
    expect(calls).toBe(8);
    expect(guard!.kill("look").receipt.spent.steps).toBe(16);
  });

  it("does not take spread out failures of different jobs for a loop", async () => {
    const letters = [..."abcdefghijklmnopqrst"];
    const done: string[] = [];
    const job = traceAgent(async (id: string) => {
      await span("chat", () => `answer ${id}`, { type: "llm", input: id });
      done.push(id);
      if ("ciq".includes(id)) throw new Error("429 rate limited");
      return id;
    }, { apiKey, name: "job" });
    await traceAgent(async () => { for (const id of letters) await job(id).catch(() => {}); }, { apiKey, name: "batch", guard: { maxCostUsd: 5 } })();
    expect(done).toEqual(letters);
  });
});
