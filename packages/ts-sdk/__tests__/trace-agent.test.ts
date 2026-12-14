import { describe, it, expect, afterEach, vi } from "vitest";
import { span, traceAgent, llmCall } from "../src/index";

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
