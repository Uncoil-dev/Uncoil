import { describe, it, expect, afterEach, vi } from "vitest";
import { currentGuard, currentRunId, span, traceAgent, llmCall, GuardStopError } from "../src/index";

const apiKey = "uncoil_sk_live_eu_test";

afterEach(() => { vi.unstubAllGlobals(); });

/** Capture every span the SDK POSTs; traceAgent builds its own client, so fetch is the seam. */
function recordFetch() {
  const sent: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return new Response("{}"); });
  return sent;
}

describe("traceAgent", () => {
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
