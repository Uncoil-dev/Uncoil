import { readFileSync } from "node:fs";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { GuardStopError, SAFE_GUARD, SpendGuard, resetGuardSpend, resolveGuard, fingerprint, killAgent, killRun, resumeAgent, resumeAll, type GuardPolicy, type GuardStep } from "../src/guard";
import { UncoilClient, UncoilLangGraphHandler, UncoilTracingProcessor, currentGuard, span, traceAgent } from "../src/index";
import { wrapOpenAI } from "../src/integrations/providers";

const llm: GuardStep = { name: "chat", type: "llm", input: "plan the trip" };
const tool = (input: unknown): GuardStep => ({ name: "search", type: "tool", input });

function run(guard: SpendGuard, step: GuardStep, result: Parameters<SpendGuard["afterStep"]>[1] = {}) {
  const reserved = guard.beforeStep(step);
  guard.afterStep(step, result, reserved);
}

function stopOf(fn: () => unknown) {
  try { fn(); } catch (error) { expect(error).toBeInstanceOf(GuardStopError); return (error as GuardStopError).receipt; }
  throw new Error("expected the guard to stop the run");
}

describe("cost cap", () => {
  it("refuses the step that would cross the cap, using the largest step so far as the reservation", () => {
    const guard = new SpendGuard({ maxCostUsd: 1 }, { runId: "run-1", agent: "planner" });
    run(guard, llm, { costUsd: 0.4, inputTokens: 100, outputTokens: 20, output: "a" });
    run(guard, { ...llm, input: "next" }, { costUsd: 0.3, output: "b" });
    const receipt = stopOf(() => guard.beforeStep({ ...llm, input: "third" }));
    expect(receipt).toMatchObject({
      primitive: "cost_cap", reason: "max_cost_usd", threshold: 1, failedClosed: false,
      runId: "run-1", agent: "planner", attemptedStep: { name: "chat", type: "llm" },
      spent: { costUsd: 0.7, tokens: 120, steps: 2 },
    });
    expect(receipt.observed).toBeCloseTo(1.1);
    expect(receipt.trail).toHaveLength(2);
  });

  it("counts reservations of steps still in flight, so parallel calls cannot overshoot together", () => {
    const guard = new SpendGuard({ maxCostUsd: 1, estimateCostUsd: () => 0.4 });
    guard.beforeStep(tool(1));
    guard.beforeStep(tool(2));
    expect(stopOf(() => guard.beforeStep(tool(3))).reason).toBe("max_cost_usd");
  });

  it("warns once when a dollar cap gets model calls without a cost", async () => {
    vi.resetModules();
    const { SpendGuard: Fresh } = await import("../src/guard");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      run(new Fresh({ maxCostUsd: 1 }), llm, { costUsd: 0.1 });
      run(new Fresh({ maxSteps: 5 }), llm, { inputTokens: 10 });
      expect(warn).not.toHaveBeenCalled();
      const capped = new Fresh({ maxCostUsd: 1, loop: false });
      run(capped, llm, { inputTokens: 10 });
      run(capped, llm, { inputTokens: 10 });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain("calculateCost");
    } finally { warn.mockRestore(); }
  });

  it("stops on token, step and time ceilings", () => {
    const tokens = new SpendGuard({ maxTokens: 50 });
    run(tokens, llm, { inputTokens: 40, outputTokens: 10 });
    expect(stopOf(() => tokens.beforeStep(llm))).toMatchObject({ reason: "max_tokens", threshold: 50, observed: 50 });

    const steps = new SpendGuard({ maxSteps: 1, loop: false });
    run(steps, llm);
    expect(stopOf(() => steps.beforeStep(llm))).toMatchObject({ reason: "max_steps", threshold: 1, observed: 2 });

    vi.useFakeTimers();
    try {
      const time = new SpendGuard({ maxDurationMs: 1_000 });
      vi.advanceTimersByTime(1_000);
      expect(stopOf(() => time.beforeStep(llm)).reason).toBe("max_duration_ms");
    } finally { vi.useRealTimers(); }
  });
});

describe("loop stop", () => {
  it("trips before a fourth identical call that keeps returning the same result", () => {
    const guard = new SpendGuard();
    for (let i = 0; i < 3; i++) run(guard, tool({ q: "weather oslo" }), { output: "no results" });
    const receipt = stopOf(() => guard.beforeStep(tool({ q: "weather oslo" })));
    expect(receipt).toMatchObject({ primitive: "loop_stop", reason: "repeated_action", threshold: 3 });
  });

  it("allows the same call while its results change", () => {
    const guard = new SpendGuard();
    for (let page = 0; page < 6; page++) run(guard, tool({ q: "docs" }), { output: `page ${page}` });
    expect(() => guard.beforeStep(tool({ q: "docs" }))).not.toThrow();
  });

  it("treats calls that differ only by ids or timestamps as the same", () => {
    expect(fingerprint({ at: "2026-12-06T01:00:00.000Z", id: "5f0c3e9a-1b2c-4d5e-8f90-123456789abc" }))
      .toBe(fingerprint({ id: "0a0b0c0d-1111-2222-3333-444455556666", at: "2026-12-07T09:30:12Z" }));
    expect(fingerprint("page 1")).not.toBe(fingerprint("page 2"));
  });

  it("never takes steps without a recorded input for repeats", () => {
    const guard = new SpendGuard();
    for (let row = 0; row < 10; row++) expect(() => run(guard, { ...tool(undefined), name: "save-row" }, { output: "saved" })).not.toThrow();
  });

  it("reads the start and the end of a long input", () => {
    const rules = "Follow the house style. ".repeat(500);
    const guard = new SpendGuard();
    for (const email of ["a", "b", "c", "d", "e"]) expect(() => run(guard, { ...llm, input: `${rules}${email}` }, { output: "spam" })).not.toThrow();
    for (const email of ["x", "x", "x"]) run(guard, { ...llm, input: `${rules}${email}` }, { output: "spam" });
    expect(stopOf(() => guard.beforeStep({ ...llm, input: `${rules}x` }))).toMatchObject({ reason: "repeated_action" });
    expect(fingerprint(`a${rules}`)).not.toBe(fingerprint(`b${rules}`));
  });

  it("trips on an oscillating A, B, A, B cycle", () => {
    const guard = new SpendGuard();
    for (let i = 0; i < 3; i++) {
      run(guard, tool("open file"), { output: "draft" });
      run(guard, llm, { output: "rewrite it" });
    }
    expect(stopOf(() => guard.beforeStep(tool("open file")))).toMatchObject({ primitive: "loop_stop", reason: "action_cycle" });
  });

  it("trips when different calls keep failing with the same error", () => {
    const guard = new SpendGuard();
    ["a", "b", "c"].forEach((q) => run(guard, tool(q), { error: new Error("rate limited, retry after 30s") }));
    const receipt = stopOf(() => guard.beforeStep(tool("d")));
    expect(receipt).toMatchObject({ primitive: "loop_stop", reason: "repeated_error" });
    expect(receipt.trail.at(-1)?.error).toContain("rate limited");
  });
});

describe("kill switch", () => {
  it("stops mid-run, aborts in-flight work, and keeps refusing until a new run", () => {
    const onStop = vi.fn();
    const guard = new SpendGuard({ onStop }, { runId: "run-9" });
    const inFlight = guard.beforeStep(llm);
    guard.checkpoint({ done: ["step 1"] });
    guard.kill("Stopped from the dashboard.");
    expect(guard.signal.aborted).toBe(true);
    guard.afterStep(llm, { costUsd: 0.2 }, inFlight);
    const receipt = stopOf(() => guard.beforeStep(tool("next")));
    expect(receipt).toMatchObject({ primitive: "kill_switch", reason: "killed", message: "Stopped from the dashboard.", checkpoint: { done: ["step 1"] } });
    expect(stopOf(() => guard.beforeStep(tool("again")))).toBe(receipt);
    expect(onStop).toHaveBeenCalledTimes(1);
  });
});

describe("fail closed", () => {
  it("stops the run with a receipt when a check throws", () => {
    const guard = new SpendGuard({ maxCostUsd: 5, estimateCostUsd: () => { throw new Error("price table missing"); } });
    const receipt = stopOf(() => guard.beforeStep(llm));
    expect(receipt).toMatchObject({ primitive: "cost_cap", reason: "check_failed", failedClosed: true });
    expect(receipt.message).toContain("price table missing");
    expect(() => guard.beforeStep(tool("x"))).toThrow(GuardStopError);
  });

  it("treats a nonsense estimate as a failed check", () => {
    const guard = new SpendGuard({ maxCostUsd: 5, estimateCostUsd: () => Number.NaN });
    expect(stopOf(() => guard.beforeStep(llm))).toMatchObject({ reason: "check_failed", failedClosed: true });
  });
});

describe("in a traced run", () => {
  function setup() {
    const sent: any[] = [];
    const client = new UncoilClient({ apiKey: "uncoil_sk_live_eu_abcdefghijklmnop", failureLinks: false });
    client.ingest = vi.fn(async (data: any) => { sent.push({ ...data }); }) as any;
    const create = vi.fn(async (params: any, _options?: { signal?: AbortSignal }) => ({
      model: params.model, choices: [{ message: { content: `answer ${create.mock.calls.length}` } }],
      usage: { prompt_tokens: 1000, completion_tokens: 200 },
    }));
    const openai = wrapOpenAI({ chat: { completions: { create } } }, { client, calculateCost: ({ inputTokens, outputTokens }) => (inputTokens + outputTokens) / 1000 * 0.25 });
    const agent = (guard: GuardPolicy, body: () => Promise<unknown>, name = "planner") =>
      span(name, body, { type: "agent", client, runId: `run-${Math.random()}`, root: true, guard });
    const stop = () => sent.find((s) => s.toolName === "guard_stop");
    return { sent, client, create, openai, agent, stop };
  }

  it("refuses the model call that would cross the cost cap, before the provider is called", async () => {
    const { create, openai, agent, stop } = setup();
    const run = agent({ maxCostUsd: 0.8 }, async () => {
      for (let i = 0; i < 5; i++) await openai.chat.completions.create({ model: "m", messages: [{ role: "user", content: `turn ${i}` }] });
    });
    await expect(run).rejects.toBeInstanceOf(GuardStopError);
    expect(create).toHaveBeenCalledTimes(2);
    expect(stop().metadata.guardReceipt).toMatchObject({ primitive: "cost_cap", reason: "max_cost_usd", threshold: 0.8, spent: { costUsd: 0.6, steps: 2 } });
  });

  it("stops a tool loop that keeps getting the same answer", async () => {
    const { agent, stop } = setup();
    const lookup = vi.fn(async () => "no results");
    const run = agent({}, async () => { while (true) await span("lookup", () => lookup(), { type: "tool", input: { q: "x" } }); });
    await expect(run).rejects.toBeInstanceOf(GuardStopError);
    expect(lookup).toHaveBeenCalledTimes(3);
    expect(stop().metadata.guardReceipt).toMatchObject({ primitive: "loop_stop", reason: "repeated_action" });
  });

  it("kill switch cancels the call in flight and blocks new runs of that agent until resumed", async () => {
    const { create, openai, agent, stop } = setup();
    create.mockImplementationOnce((_params, options) => new Promise((_resolve, reject) => {
      options?.signal?.addEventListener("abort", () => reject(options.signal!.reason));
      setTimeout(() => killAgent("planner", "Stopped from the terminal."), 1);
    }));
    try {
      const run = agent({}, async () => { await openai.chat.completions.create({ model: "m", messages: [] }); });
      await expect(run).rejects.toBeInstanceOf(GuardStopError);
      expect(stop().metadata.guardReceipt).toMatchObject({ primitive: "kill_switch", reason: "killed" });
      expect(stop().errorMessage).toBe("Stopped from the terminal.");
      const body = vi.fn(async () => "ran");
      await expect(agent({}, body)).rejects.toBeInstanceOf(GuardStopError);
      expect(body).not.toHaveBeenCalled();
      resumeAgent("planner");
      await expect(agent({}, body)).resolves.toBe("ran");
    } finally { resumeAll(); }
  });

  it("ends a run killed during its last step as stopped, even when the step ignores the abort", async () => {
    const { client } = setup();
    const runId = "run-ignores-abort";
    const run = span("planner", async () => {
      await span("slow tool", () => { killRun(runId, "Stopped mid-step."); return "done"; }, { type: "tool" });
      return "finished";
    }, { type: "agent", client, runId, root: true, guard: {} });
    await expect(run).rejects.toMatchObject({ receipt: { primitive: "kill_switch", message: "Stopped mid-step." } });
  });

  it("keeps error text out of the receipt metadata when content capture is off", async () => {
    const { client, sent } = setup();
    (client as unknown as { captureContent: boolean }).captureContent = false;
    const fail = () => { throw new Error("secret customer text"); };
    const run = span("planner", async () => {
      for (const q of ["a", "b", "c", "d"]) await span("lookup", fail, { type: "tool", input: q }).catch(() => {});
    }, { type: "agent", client, runId: "run-private", root: true, guard: {} });
    await expect(run).rejects.toBeInstanceOf(GuardStopError);
    const stop = sent.find((s) => s.toolName === "guard_stop");
    expect(JSON.stringify(stop.metadata)).not.toContain("secret customer text");
  });

  it('guard: "safe" stops a run at 100 steps and at 3 identical repeats, and expensive calls at $5', async () => {
    const { client } = setup();
    const runWith = (body: () => Promise<unknown>) => span("planner", body, { type: "agent", client, runId: `run-${Math.random()}`, root: true, guard: "safe" });
    await expect(runWith(async () => {
      for (let i = 0; i < 101; i++) await span("step", () => i, { type: "tool", input: i });
    })).rejects.toMatchObject({ receipt: { reason: "max_steps", threshold: 100 } });
    await expect(runWith(async () => {
      for (let i = 0; i < 4; i++) await span("lookup", () => "same", { type: "tool", input: "q" });
    })).rejects.toMatchObject({ receipt: { reason: "repeated_action", threshold: 3 } });
    await expect(runWith(async () => {
      await span("big", (step) => { step.set({ costUsd: 5 }); }, { type: "llm", input: "a" });
      await span("next", () => 1, { type: "tool", input: "b" });
    })).rejects.toMatchObject({ receipt: { reason: "max_cost_usd", threshold: 5 } });
  });

  it("dryRun records the would-have-stopped span once and lets the run finish", async () => {
    const { client, sent } = setup();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const onStop = vi.fn();
    const result = await span("planner", async () => {
      for (let i = 0; i < 5; i++) await span("step", () => i, { type: "tool", input: i });
      return "done";
    }, { type: "agent", client, runId: "run-dry", root: true, guard: { maxSteps: 2, dryRun: true, onStop } });
    expect(result).toBe("done");
    const stops = sent.filter((s) => s.toolName === "guard_stop");
    expect(stops).toHaveLength(1);
    expect(stops[0].metadata).toMatchObject({ dry_run: true, guardReceipt: { reason: "max_steps", dryRun: true } });
    expect(stops[0].errorType).toBeUndefined();
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("rejects a guard value that is neither safe nor a policy", () => {
    expect(() => resolveGuard("strict" as never)).toThrow(TypeError);
    expect(resolveGuard(undefined)).toBeUndefined();
    expect(resolveGuard({ maxCostUsd: 1 })).toEqual({ maxCostUsd: 1 });
  });

  it("fails closed and records the receipt when a check breaks", async () => {
    const { create, openai, agent, stop, sent } = setup();
    const run = agent({ maxCostUsd: 1, estimateCostUsd: () => { throw new Error("no price for model"); } }, async () => {
      await openai.chat.completions.create({ model: "m", messages: [] });
    });
    await expect(run).rejects.toThrow("no price for model");
    expect(create).not.toHaveBeenCalled();
    expect(stop()).toMatchObject({ spanType: "error", errorType: "GuardStopError" });
    expect(stop().metadata.guardReceipt).toMatchObject({ failedClosed: true, reason: "check_failed" });
    expect(sent.find((s) => s.spanType === "error" && s.toolName === "planner")).toBeTruthy();
  });
});

describe("remote kill switch", () => {
  const key = "uncoil_sk_live_eu_abcdefghijklmnop";
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  function stubServer(answer: (url: string) => Response | Promise<Response>) {
    const ingested: any[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/api/ingest")) { ingested.push(JSON.parse(String(init?.body))); return new Response("{}"); }
      return answer(url);
    }));
    return ingested;
  }
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  it("stops a run when an agent halt is flipped mid-run, with one receipt naming the scope", async () => {
    let halted = false;
    const ingested = stubServer((url) => {
      expect(url).toContain("/api/guard/halts?runId=run-remote&agent=planner");
      return json(halted ? { halted: true, scope: "agent", reason: "runaway planner" } : { halted: false });
    });
    try {
      const client = new UncoilClient({ apiKey: key, failureLinks: false });
      const run = span("planner", async () => {
        for (;;) { await span("think", () => wait(2), { type: "llm" }); halted = true; }
      }, { type: "agent", client, runId: "run-remote", root: true, guard: { remoteKillSwitch: { refreshMs: 5 }, loop: false } });
      await expect(run).rejects.toMatchObject({ receipt: { primitive: "kill_switch", scope: "agent", message: "runaway planner" } });
      await wait(20);
      expect(ingested.filter((s) => s.toolName === "guard_stop")).toHaveLength(1);
    } finally { vi.unstubAllGlobals(); }
  });

  it("does not start a run when the kill switch cannot be reached (fail closed)", async () => {
    stubServer(() => json({ error: "down" }, 503));
    try {
      const body = vi.fn(async () => "ran");
      const client = new UncoilClient({ apiKey: key, failureLinks: false });
      const run = span("planner", body, { type: "agent", client, runId: "run-down", root: true, guard: { remoteKillSwitch: true } });
      await expect(run).rejects.toMatchObject({ receipt: { primitive: "kill_switch", reason: "check_failed", failedClosed: true } });
      expect(body).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });

  it("stops once the switch has been unreachable for longer than maxStaleMs", async () => {
    let up = true;
    stubServer(() => (up ? json({ halted: false }) : Promise.reject(new TypeError("fetch failed"))));
    try {
      const client = new UncoilClient({ apiKey: key, failureLinks: false });
      const run = span("planner", async () => {
        up = false;
        for (;;) await span("think", () => wait(5), { type: "llm" });
      }, { type: "agent", client, runId: "run-stale", root: true, guard: { remoteKillSwitch: { refreshMs: 5, maxStaleMs: 30 }, loop: false } });
      await expect(run).rejects.toMatchObject({ receipt: { primitive: "kill_switch", reason: "check_failed", failedClosed: true } });
    } finally { vi.unstubAllGlobals(); }
  });

  it("keeps a healthy run going when only sending traces fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/api/ingest")) throw new TypeError("trace export down");
      return json({ halted: false });
    }));
    try {
      const client = new UncoilClient({ apiKey: key, failureLinks: false, onError: () => {} });
      const run = span("planner", async () => { for (let i = 0; i < 3; i++) await span(`step ${i}`, () => i, { type: "tool" }); return "done"; },
        { type: "agent", client, runId: "run-ok", root: true, guard: { remoteKillSwitch: true } });
      await expect(run).resolves.toBe("done");
    } finally { vi.unstubAllGlobals(); }
  });
});

describe("project cost cap from the remote check", () => {
  it("applies the lower of the project cap and the local cap, and keeps the last cap when a check fails", async () => {
    let answer: () => Promise<{ halted: boolean; maxCostUsd?: number | null }> = async () => ({ halted: false, maxCostUsd: 1 });
    const guard = new SpendGuard({ maxCostUsd: 5, remote: { check: () => answer(), refreshMs: 5 } });
    await guard.start();
    run(guard, { name: "a", type: "llm" }, { costUsd: 0.6 });
    answer = async () => { throw new Error("offline"); };
    await new Promise((resolve) => setTimeout(resolve, 20));
    const receipt = stopOf(() => { run(guard, { name: "b", type: "llm" }, { costUsd: 0.6 }); guard.beforeStep({ name: "c", type: "llm" }); });
    expect(receipt).toMatchObject({ reason: "max_cost_usd", threshold: 1 });
    guard.close();
  });

  it("uses the local cap when the project has none, even if it had one earlier", async () => {
    let cap: number | null = 0.5;
    const guard = new SpendGuard({ maxCostUsd: 5, remote: { check: async () => ({ halted: false, maxCostUsd: cap }), refreshMs: 5 } });
    await guard.start();
    cap = null;
    await new Promise((resolve) => setTimeout(resolve, 20));
    run(guard, { name: "a", type: "llm" }, { costUsd: 0.6 });
    expect(() => guard.beforeStep({ name: "b", type: "llm" })).not.toThrow();
    guard.close();
  });
});

describe("after the run ends", () => {
  it("ignores a kill switch answer that arrives once the run has closed", async () => {
    let answer!: (value: { halted: boolean }) => void;
    const guard = new SpendGuard({ remote: { check: () => new Promise((resolve) => { answer = resolve; }) } });
    const started = guard.start();
    guard.close();
    answer({ halted: true });
    await started;
    expect(guard.stopped).toBeUndefined();
  });
});

describe("stop error fields", () => {
  function errorOf(fn: () => unknown): GuardStopError {
    try { fn(); } catch (error) { return error as GuardStopError; }
    throw new Error("expected the guard to stop the run");
  }

  it("names the cost limit, the value reached and the spend so far", () => {
    const guard = new SpendGuard({ maxCostUsd: 1 });
    run(guard, llm, { costUsd: 0.4, inputTokens: 10, outputTokens: 5, output: "a" });
    const error = errorOf(() => { run(guard, { ...llm, input: "b" }, { costUsd: 0.3, output: "b" }); guard.beforeStep({ ...llm, input: "c" }); });
    expect(error).toMatchObject({ primitive: "cost_cap", reason: "max_cost_usd", limit: 1, failedClosed: false });
    expect(error.observed).toBeCloseTo(1.1);
    expect(error.message).toContain("limit $1; reached $1.1");
    expect(error.message).toContain("spent $0.7, 15 tokens, 2 steps");
    expect(error.message).toContain("https://uncoil.dev/docs/spend-guard");
  });

  it("names the step limit", () => {
    const guard = new SpendGuard({ maxSteps: 1 });
    run(guard, tool("a"));
    const error = errorOf(() => guard.beforeStep(tool("b")));
    expect(error).toMatchObject({ reason: "max_steps", limit: 1, observed: 2 });
    expect(error.message).toContain("limit 1 steps; reached 2 steps");
  });

  it("names a loop stop", () => {
    const guard = new SpendGuard({ loop: { maxRepeats: 2 } });
    const error = errorOf(() => { for (let i = 0; i < 5; i++) run(guard, tool("same"), { output: "same" }); });
    expect(error).toMatchObject({ primitive: "loop_stop", reason: "repeated_action", limit: 2, observed: 2 });
  });

  it("names the kill switch scope and reason", () => {
    const guard = new SpendGuard({}, { agent: "planner" });
    guard.kill("Paused from the dashboard.", "agent");
    const error = errorOf(() => guard.beforeStep(tool("x")));
    expect(error).toMatchObject({ primitive: "kill_switch", reason: "killed", scope: "agent", limit: undefined });
    expect(error.message).toContain("Paused from the dashboard. [reason killed; scope agent;");
  });

  it("marks a check that could not run as failed closed", () => {
    const guard = new SpendGuard({ estimateCostUsd: () => { throw new Error("no price"); }, maxCostUsd: 1 });
    const error = errorOf(() => guard.beforeStep(llm));
    expect(error).toMatchObject({ reason: "check_failed", failedClosed: true });
  });
});

describe("per-user and per-session caps", () => {
  const ask = (n: number): GuardStep => ({ name: "chat", type: "llm", input: `q${n}` });

  it("stops a user across runs inside the window and lets them back in after it passes", () => {
    vi.useFakeTimers();
    try {
      resetGuardSpend();
      const policy: GuardPolicy = { maxCostPerUserUsd: 1, userWindowMs: 60_000 };
      const first = new SpendGuard(policy, { userId: "u1" });
      run(first, ask(1), { costUsd: 0.6, output: "a" });
      run(first, ask(2), { costUsd: 0.5, output: "b" });
      const receipt = stopOf(() => new SpendGuard(policy, { userId: "u1" }).beforeStep(ask(3)));
      expect(receipt).toMatchObject({ primitive: "cost_cap", reason: "user_cap", threshold: 1 });
      expect(receipt.observed).toBeCloseTo(1.1);
      // Another user and a run with no user id are unaffected.
      expect(() => new SpendGuard(policy, { userId: "u2" }).beforeStep(ask(4))).not.toThrow();
      expect(() => new SpendGuard(policy).beforeStep(ask(5))).not.toThrow();
      vi.advanceTimersByTime(60_001);
      expect(() => new SpendGuard(policy, { userId: "u1" }).beforeStep(ask(6))).not.toThrow();
    } finally { vi.useRealTimers(); }
  });

  it("caps a session without a window and ignores other sessions", () => {
    resetGuardSpend();
    const policy: GuardPolicy = { maxCostPerSessionUsd: 0.5 };
    run(new SpendGuard(policy, { sessionId: "s1" }), ask(1), { costUsd: 0.5, output: "a" });
    expect(stopOf(() => new SpendGuard(policy, { sessionId: "s1" }).beforeStep(ask(2))).reason).toBe("session_cap");
    expect(() => new SpendGuard(policy, { sessionId: "s2" }).beforeStep(ask(2))).not.toThrow();
  });

  it("tracks at most 1000 users, forgetting the least recently used first", () => {
    resetGuardSpend();
    const policy: GuardPolicy = { maxCostPerUserUsd: 1 };
    for (let i = 0; i <= 1000; i++) run(new SpendGuard(policy, { userId: `user-${i}` }), ask(i), { costUsd: 2, output: i });
    expect(() => new SpendGuard(policy, { userId: "user-0" }).beforeStep(ask(0))).not.toThrow();
    expect(stopOf(() => new SpendGuard(policy, { userId: "user-1000" }).beforeStep(ask(0))).reason).toBe("user_cap");
  });
});

describe("framework integrations", () => {
  function setup() {
    const client = new UncoilClient({ apiKey: "uncoil_sk_live_eu_abcdefghijklmnop", failureLinks: false });
    client.ingest = vi.fn(async () => {}) as any;
    const calculateCost = () => 0.4;
    const agent = (guard: GuardPolicy, body: () => Promise<unknown>) => span("agent", body, { type: "agent", client, runId: `run-${Math.random()}`, root: true, guard });
    return { client, calculateCost, agent };
  }

  // Plays a run the way the Agents SDK does: errors thrown by a processor are dropped, tool inputs arrive after the
  // span has started, every model answer has a new id, and only an aborted signal ends the run early.
  type Call = { input: string; output?: string; error?: object };
  const redacted = { message: "Error running tool (non-fatal)", data: { error: "Tool execution failed. Error details are redacted." } };
  function agentsRun(calls: Call[], guard: GuardPolicy, options: { signal?: boolean; stopOnTool?: boolean } = {}) {
    const { client, calculateCost, agent } = setup();
    const processor = new UncoilTracingProcessor({ client, calculateCost });
    const ran: string[] = [];
    let id = 0;
    const span = async (spanData: any, end: object, error: object | null = null) => {
      const s = { spanId: `s${++id}`, traceId: "t", parentId: null, spanData, error: null as object | null };
      await processor.onSpanStart(s).catch(() => {});
      const aborted = options.signal && currentGuard()!.signal.aborted;
      Object.assign(s.spanData, end);
      s.error = aborted ? { message: "Request was aborted." } : error;
      await processor.onSpanEnd(s).catch(() => {});
      if (aborted) throw new Error("Request was aborted.");
    };
    const model = () => span({ type: "response" }, { _input: `turn ${id}`, _response: { id: `r${id}`, model: "m", usage: { input_tokens: 1, output_tokens: 1 }, output: [{ id: `r${id}` }] } });
    const result = agent(guard, async () => {
      for (const call of calls) {
        await model();
        await span({ type: "function", name: "lookup", input: "", output: "" }, { input: call.input, output: call.output ?? "" }, call.error);
        ran.push(call.input);
      }
      if (options.stopOnTool) return calls.at(-1)!.output;
      await model();
      return "the answer";
    });
    return { result, ran, ingest: client.ingest as ReturnType<typeof vi.fn> };
  }
  const same = (n: number): Call[] => Array.from({ length: n }, () => ({ input: "x", output: "none" }));
  const quiet = () => vi.spyOn(console, "warn").mockImplementation(() => {});

  it("OpenAI Agents: a loop of identical calls stops the run once it has the guard's signal", async () => {
    const run = agentsRun(same(8), { loop: { maxToolRepeats: 3 } }, { signal: true });
    await expect(run.result).rejects.toMatchObject({ receipt: { primitive: "loop_stop", reason: "repeated_action" } });
    expect(run.ran).toHaveLength(4);
  });

  it("warns once about a repeat with model calls in between, and stops the run only with maxToolRepeats", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const run = agentsRun(same(30), {}, { signal: true });
    await expect(run.result).resolves.toBe("the answer");
    expect(run.ran).toHaveLength(30);
    expect(warn.mock.calls.filter(([text]) => String(text).includes("maxToolRepeats: 10"))).toHaveLength(1);
    const limited = agentsRun(same(30), { loop: { maxToolRepeats: 10 } }, { signal: true });
    await expect(limited.result).rejects.toMatchObject({ receipt: { reason: "repeated_action", threshold: 10 } });
    expect(limited.ran).toHaveLength(11);
  });

  it("OpenAI Agents: different calls and polling that finishes are not loops, whatever their errors look like", async () => {
    const guard = { loop: { maxToolRepeats: 3 } };
    const failing = agentsRun(["a", "b", "c", "d"].map((input) => ({ input, error: redacted })), guard, { signal: true });
    await expect(failing.result).resolves.toBe("the answer");
    const polling = agentsRun([...same(3), { input: "x", output: "finished" }], guard, { signal: true });
    await expect(polling.result).resolves.toBe("the answer");
    // Long numbers count as the same in the text comparison, but these are different records.
    const records = agentsRun([1, 2, 3, 4, 5].map((n) => ({ input: `{"id":100000${n}}`, error: redacted })), guard, { signal: true });
    await expect(records.result).resolves.toBe("the answer");
    // With sensitive data off the SDK sends neither inputs nor outputs, so nothing can be called a repeat.
    for (const error of [undefined, redacted]) {
      const hidden = agentsRun(Array.from({ length: 5 }, () => ({ input: "", error })), guard, { signal: true });
      await expect(hidden.result).resolves.toBe("the answer");
    }
    const stuck = agentsRun(Array.from({ length: 4 }, () => ({ input: "a", error: redacted })), guard, { signal: true });
    await expect(stuck.result).rejects.toMatchObject({ receipt: { reason: "repeated_error" } });
  });

  it("OpenAI Agents: a run that finishes past a stop it never saw keeps its answer and every step", async () => {
    const warn = quiet();
    const run = agentsRun(same(5), { loop: { maxToolRepeats: 3 } });
    await expect(run.result).resolves.toBe("the answer");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("currentGuard()?.signal");
    const sent = run.ingest.mock.calls.map(([data]) => data);
    expect(sent.filter((s) => s.spanType === "tool_call")).toHaveLength(5);
    expect(sent.filter((s) => s.toolName === "guard_stop")).toHaveLength(1);
    expect(sent.at(-1)).toMatchObject({ toolName: "agent", spanType: "run_end" });
    // The tool that hit the cap is also the answer, so no model call follows the stop.
    await expect(agentsRun(same(1), { maxCostUsd: 0.4 }, { stopOnTool: true }).result).resolves.toBe("none");
    warn.mockRestore();
  });

  it("OpenAI Agents: model calls count toward the cost cap and the signal carries the stop to the caller", async () => {
    const run = agentsRun(["a", "b", "c", "d"].map((input) => ({ input, output: input })), { maxCostUsd: 1 }, { signal: true });
    await expect(run.result).rejects.toMatchObject({ receipt: { reason: "max_cost_usd" } });
    expect(run.ran).toEqual(["a", "b"]);
  });

  it("OpenAI Agents: a killed run ends as stopped even if it finished", async () => {
    const warn = quiet();
    const { client, agent } = setup();
    const processor = new UncoilTracingProcessor({ client });
    await expect(agent({}, async () => {
      const s = { spanId: "m", traceId: "t", parentId: null, spanData: { type: "response" }, error: null };
      await processor.onSpanStart(s);
      currentGuard()!.kill("Stopped by hand.");
      await processor.onSpanEnd(s);
      return "the answer";
    })).rejects.toMatchObject({ receipt: { primitive: "kill_switch" } });
    warn.mockRestore();
  });

  it("LangGraph handler model calls count toward the step limit and surface the stop", async () => {
    const { client, calculateCost, agent } = setup();
    const handler = new UncoilLangGraphHandler({ client, calculateCost });
    let started = 0;
    await expect(agent({ maxSteps: 2, loop: false }, async () => {
      expect(handler.raiseError).toBe(true);
      for (let i = 0; i < 5; i++) {
        await handler.handleLLMStart({}, ["hi"], `r${i}`, undefined, undefined, undefined, undefined, undefined);
        started++;
        await handler.handleLLMEnd({ generations: [[{ text: "ok" }]] }, `r${i}`);
      }
    })).rejects.toBeInstanceOf(GuardStopError);
    expect(started).toBe(2);
  });

  it("LangGraph handler swallows ordinary handler errors inside a guarded run", async () => {
    const { client, calculateCost, agent } = setup();
    const handler = new UncoilLangGraphHandler({ client, calculateCost });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const malformed = { get generations(): never { throw new Error("malformed output"); } };
    await agent({ maxSteps: 5, loop: false }, async () => {
      handler.handleLLMStart({}, ["hi"], "r0", undefined, undefined, undefined, undefined, undefined);
      expect(() => handler.handleLLMEnd(malformed, "r0")).not.toThrow();
    });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

interface ParityCase {
  name: string; policy: GuardPolicy | "safe" | { killed?: string; estimateCostUsd?: number; [key: string]: unknown };
  steps: string | Array<{ name: string; type: string; input?: unknown; output?: unknown; error?: string; costUsd?: number; inputTokens?: number; outputTokens?: number }>;
  stopAt: number | null; primitive?: string; reason?: string; threshold?: number; observed?: number; scope?: string; failedClosed?: boolean; spent?: { tokens: number; steps: number };
}
const parity = JSON.parse(readFileSync(new URL("../../guard-parity.json", import.meta.url), "utf8")) as {
  fingerprints: Array<{ value: unknown; hash?: string; same_as?: unknown }>; cases: ParityCase[];
};

describe("parity with the Python SDK (shared cases in packages/guard-parity.json)", () => {
  it.each(parity.fingerprints)("fingerprints $value the same as Python", ({ value, hash, same_as }) => {
    if (hash) expect(fingerprint(value)).toBe(hash);
    if (same_as !== undefined) expect(fingerprint(value)).toBe(fingerprint(same_as));
  });

  it.each(parity.cases)("$name", (c) => {
    const policy = resolveGuard(c.policy as GuardPolicy | "safe")!;
    const { killed, estimateCostUsd, ...limits } = policy as GuardPolicy & { killed?: string; estimateCostUsd?: unknown };
    const guard = new SpendGuard({ ...limits, ...(estimateCostUsd !== undefined ? { estimateCostUsd: () => estimateCostUsd as number } : {}) });
    if (killed) guard.kill(killed);
    const steps = c.steps === "repeat:101" ? Array.from({ length: 101 }, (_, i) => ({ name: "s", type: "tool", input: i, output: `r${i}` })) : c.steps as Exclude<ParityCase["steps"], string>;
    let stoppedAt: number | null = null;
    let receipt: GuardStopError["receipt"] | undefined;
    for (const [i, s] of steps.entries()) {
      const step: GuardStep = { name: s.name, type: s.type, input: s.input };
      try {
        const reserved = guard.beforeStep(step);
        guard.afterStep(step, { costUsd: s.costUsd, inputTokens: s.inputTokens, outputTokens: s.outputTokens, output: s.output, error: s.error === undefined ? undefined : new Error(s.error) }, reserved);
      } catch (error) { stoppedAt = i; receipt = (error as GuardStopError).receipt; break; }
    }
    expect(stoppedAt).toBe(c.stopAt);
    if (c.stopAt === null) return;
    expect(receipt).toMatchObject({ primitive: c.primitive, reason: c.reason, failedClosed: c.failedClosed ?? false });
    for (const key of ["threshold", "observed", "scope"] as const) if (c[key] !== undefined) expect(receipt![key]).toBe(c[key]);
    if (c.spent) expect(receipt!.spent).toMatchObject(c.spent);
  });
});

describe("an agent with a guard inside another agent with a guard", () => {
  const apiKey = "uncoil_sk_live_eu_abcdefghijklmnop";
  function setup(outerGuard: GuardPolicy, innerGuard: GuardPolicy, body: (inner: () => Promise<unknown>) => Promise<unknown>, calls = 5) {
    const sent: any[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return new Response("{}"); });
    onTestFinished(() => { vi.unstubAllGlobals(); resetGuardSpend(); });
    const seen: { signal?: AbortSignal } = {};
    const inner = traceAgent(async function inner() {
      seen.signal = currentGuard()!.signal;
      for (let i = 0; i < calls; i++) await span("chat", (step) => { step.set({ costUsd: 0.3 }); return i; }, { type: "llm", input: i });
    }, { apiKey, guard: innerGuard });
    const run = traceAgent(async function outer() { return body(inner); }, { apiKey, guard: outerGuard, endUserId: "u1", failureLinks: false });
    return { sent, run, seen, count: () => sent.filter((s) => s.toolName === "chat").length };
  }

  it("stops at its own cap and lets the outer agent go on, which has counted the spend", async () => {
    let spent = 0;
    const { sent, run, count } = setup({ maxCostUsd: 5 }, { maxCostUsd: 0.7 }, async (inner) => {
      await expect(inner()).rejects.toBeInstanceOf(GuardStopError);
      expect(currentGuard()!.stopped).toBeUndefined();
      spent = currentGuard()!.kill("look").receipt.spent.costUsd;
    });
    await expect(run()).rejects.toMatchObject({ primitive: "kill_switch" });
    expect(count()).toBe(2);
    expect(spent).toBeCloseTo(0.6);
    const [own] = sent.filter((s) => s.toolName === "guard_stop");
    expect(own).toMatchObject({ spanType: "tool", endUserId: "u1", metadata: { guardReceipt: { agent: "inner", primitive: "cost_cap" } } });
    // The server reads `primitive` as "the whole run was stopped".
    expect(own.metadata).not.toHaveProperty("primitive");
  });

  it("is stopped by the outer cap, also in the middle of a step", async () => {
    const { run, seen, count } = setup({ maxCostUsd: 0.7 }, { maxCostUsd: 5 }, (inner) => inner());
    await expect(run()).rejects.toMatchObject({ reason: "max_cost_usd", limit: 0.7 });
    expect(count()).toBe(2);
    expect(seen.signal!.aborted).toBe(true);
  });

  it("counts a step a framework reports late once with the outer guard too, and lets a finished answer stand for both", () => {
    const outer = new SpendGuard({ maxCostUsd: 1, maxSteps: 4 });
    const inner = new SpendGuard({ maxCostUsd: 5 }, {}, outer);
    inner.record(llm, { costUsd: 0.1, output: "a" });
    inner.addSpend(0.2, 10, 0.3);
    inner.forget(llm, inner.beforeStep(llm)); // checked and counted again by its own observer
    inner.record({ ...llm, input: "b" }, { costUsd: 0.6, output: "b" });
    inner.record({ ...llm, input: "c" }, { costUsd: 0.2, output: "c" });
    expect(() => inner.check({ ...llm, input: "d" })).toThrow(expect.objectContaining({ reason: "max_cost_usd" }));
    expect(outer.stopped).toMatchObject({ spent: { steps: 3, tokens: 10 } });
    expect(outer.stopped!.spent.costUsd).toBeCloseTo(1.1);
    expect(inner.signal.aborted).toBe(true);
    expect([inner.ranPastStop("answer"), outer.ranPastStop("answer")]).toEqual([false, false]);
    inner.noteOutran("llm", null);
    expect([inner.ranPastStop("answer"), outer.ranPastStop("answer")]).toEqual([true, true]);
    inner.noteObeyed();
    expect([inner.ranPastStop("answer"), outer.ranPastStop("answer")]).toEqual([false, false]);
  });

  it("compares steps for loops within one agent, not between agents that work side by side", async () => {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const run = (agents: number, reads: number) => {
      const inner = traceAgent(async function inner(i: number) {
        await wait(i * 5);
        for (let n = 0; n < reads; n++) { await span("get_schema", () => ({ tables: 3 }), { type: "tool", input: { db: "main" } }); await wait(1); }
        await wait(40);
        return i;
      }, { apiKey });
      return traceAgent(async function outer() { return Promise.all(Array.from({ length: agents }, (_, i) => inner(i))); }, { apiKey, guard: { ...SAFE_GUARD, loop: { maxRepeats: 3, maxToolRepeats: 3 } } as GuardPolicy, failureLinks: false })();
    };
    vi.stubGlobal("fetch", async () => new Response("{}"));
    onTestFinished(() => { vi.unstubAllGlobals(); });
    expect(await run(6, 2)).toEqual([0, 1, 2, 3, 4, 5]);
    await expect(run(1, 9)).rejects.toMatchObject({ reason: "repeated_action" });
  });

  it("adds what a user spends once", async () => {
    const policy = { maxCostPerUserUsd: 1 };
    const { run, count } = setup(policy, policy, (inner) => inner(), 3);
    await run();
    expect(count()).toBe(3);
    const guard = new SpendGuard(policy, { userId: "u1" });
    guard.beforeStep(llm);
    guard.afterStep(llm, { costUsd: 0.2 });
    expect(stopOf(() => guard.beforeStep(llm)).observed).toBeCloseTo(1.1);
  });
});
