import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { argumentsFrom, judgeRerun, runRerun, runRerunSet, type RecordedStep } from "../src/rerun";
import { span, toolCall, traceAgent } from "../src/index";

const KEY = "uncoil_sk_live_test_rerun";
const FAILED_RUN = { run: { status: "failed", name: "refund" }, failure: { stepId: "s1", stepName: "issue_refund" } };
const step = (toolName: string, at: number, error?: string, parentSpanId: string | undefined = "root"): RecordedStep => ({ toolName, spanType: "tool", parentSpanId, createdAt: new Date(at).toISOString(), latencyMs: 10, ...(error ? { errorType: "Error", errorMessage: error } : {}) });

describe("judgeRerun", () => {
  it("passes only when the step that failed was reached and got through", () => {
    expect(judgeRerun("issue_refund", [step("find_order", 0), step("issue_refund", 20)]).status).toBe("passed");
    expect(judgeRerun("issue_refund", [step("find_order", 0)]).status).toBe("not_reached");
    expect(judgeRerun("issue_refund", []).status).toBe("nothing_recorded");
  });

  it("still fails when the agent hides the error of the step in its answer", () => {
    expect(judgeRerun("issue_refund", [step("issue_refund", 0, "refused")])).toMatchObject({ status: "still_failing", message: expect.stringContaining("Error: refused") });
  });

  it("counts a later retry as getting through, but not a call that ran beside the failed one", () => {
    expect(judgeRerun("issue_refund", [step("issue_refund", 0, "busy"), step("issue_refund", 50)]).status).toBe("passed");
    expect(judgeRerun("issue_refund", [step("issue_refund", 0, "refused"), step("issue_refund", 5)]).status).toBe("still_failing");
  });

  it("does not take a call with another input as proof that the failed one works", () => {
    const refund = (order: string, at: number, error?: string) => ({ ...step("issue_refund", at, error), input: { order } });
    expect(judgeRerun("issue_refund", [refund("ord_1", 0, "refused"), refund("ord_2", 50)]).status).toBe("other_input");
    expect(judgeRerun("issue_refund", [refund("ord_1", 0, "busy"), refund("ord_1", 50)]).status).toBe("passed");
  });

  it("takes a call as proof only when it had the input of the call that failed", () => {
    const refund = (input?: unknown): RecordedStep[] => [{ ...step("issue_refund", 0), input }];
    expect(judgeRerun("issue_refund", refund('{"order":"ord_1","usd":49}'), undefined, '{ "usd": 49, "order": "ord_1" }').status).toBe("passed");
    expect(judgeRerun("issue_refund", refund('["ord_2"]'), undefined, '["ord_1"]')).toMatchObject({ status: "other_input", message: expect.stringContaining('["ord_1"]\nThis run: ["ord_2"]') });
    // Both read as 1234567890123456800 once parsed.
    expect(judgeRerun("issue_refund", refund("[1234567890123456789]"), undefined, "[1234567890123456788]").status).toBe("other_input");
    expect(judgeRerun("issue_refund", refund('["ord_2"]'), new Error("boom"), '["ord_1"]').message).not.toContain("works now");
    // Two orders that were both hidden read the same.
    for (const [before, now] of [["", '["ord_1"]'], ['["ord_1"]', undefined], ["", undefined], ['["[REDACTED_EMAIL]"]', '["[REDACTED_EMAIL]"]']]) {
      expect(judgeRerun("issue_refund", refund(now), undefined, before).status).toBe("no_evidence");
    }
  });

  it("names the other step when the run now fails somewhere else", () => {
    const verdict = judgeRerun("issue_refund", [step("issue_refund", 0), step("send_email", 20, "no address")], new Error("no address"));
    expect(verdict.status).toBe("other_failure");
    expect(verdict.message).toContain("issue_refund works now, but the run failed at another step: send_email failed.");
  });

  it("does not pass when the agent returned a failure that failedWhen recorded", () => {
    const refund = step("issue_refund", 0);
    const root = (error?: string) => ({ ...step("support", 0, error), parentSpanId: undefined });
    expect(judgeRerun("issue_refund", [refund, root("no answer")])).toMatchObject({ status: "other_failure", message: expect.stringContaining("support failed. Error: no answer") });
    const loose = { ...step("chat", 5, "busy"), parentSpanId: undefined, metadata: { implicitRoot: true } };
    expect(judgeRerun("issue_refund", [refund, root(), loose]).status).toBe("passed");
  });
});

it("reads a recorded call back as its arguments", () => {
  expect(argumentsFrom('["refund ord_1",{"dryRun":true}]')).toEqual(["refund ord_1", { dryRun: true }]);
  expect(argumentsFrom("refund ord_1")).toEqual(["refund ord_1"]);
});

describe("runRerun", () => {
  let server: Server, host: string, sent: Record<string, any>[], rootInput: string, stepInput: string, stepType: string, stepError: string, newest: string, rows: Record<string, unknown>[], busy: number;
  beforeEach(async () => {
    sent = [];
    rows = [];
    busy = 0;
    rootInput = '["refund ord_1"]';
    stepInput = '["ord_1"]';
    stepType = "tool";
    stepError = 'No capture "auth_6Q" found';
    newest = "refund ord_1";
    server = createServer((request, response) => {
      let body = "";
      request.on("data", (part) => { body += part; });
      request.on("end", () => {
        if (request.method === "POST") sent.push(...[JSON.parse(body)].flat());
        const spans = [{ parentSpanId: null, input: rootInput }, { parentSpanId: "root", input: JSON.stringify([{ role: "user", content: "refund ord_0" }, { role: "assistant", content: "Done" }, { role: "user", content: newest }]) }, { spanId: "s1", parentSpanId: "root", type: stepType, input: stepInput, errorMessage: stepError }];
        response.setHeader("content-type", "application/json");
        const url = new URL(request.url!, "http://localhost");
        if (url.pathname === "/api/v1/runs/run_old" && busy-- > 0) { response.writeHead(429, { "retry-after": "0.01" }); return response.end("{}"); }
        if (url.pathname === "/api/v1/runs/run_unread") return response.end(JSON.stringify({ ...FAILED_RUN, failure: null }));
        if (url.pathname === "/api/v1/runs/run_gone" || (url.pathname === "/api/v1/datasets" && url.searchParams.get("name") !== "Refund checks")) { response.statusCode = 404; return response.end("{}"); }
        const from = Number(url.searchParams.get("cursor") ?? 0);
        if (url.pathname === "/api/v1/datasets") return response.end(JSON.stringify({ items: rows.slice(from, from + 2), next_cursor: from + 2 < rows.length ? String(from + 2) : null }));
        response.end(JSON.stringify(request.url?.includes("/spans") ? { spans } : FAILED_RUN));
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    vi.stubEnv("UNCOIL_API_KEY", KEY);
    vi.stubEnv("UNCOIL_HOST", host);
  });
  afterEach(() => { vi.unstubAllEnvs(); server.close(); delete (globalThis as any).testAgent; });

  function agentFile(agent: (...args: any[]) => unknown) {
    const cwd = mkdtempSync(join(tmpdir(), "rerun-"));
    (globalThis as any).testAgent = agent;
    writeFileSync(join(cwd, "agent.mjs"), "export const refund = (...args) => globalThis.testAgent(...args);\n");
    return { cwd, target: "./agent.mjs:refund", runId: "run_old", out: () => {} };
  }

  it("calls the agent with the recorded request and marks the new run with the old one", async () => {
    const asked: string[] = [];
    const agent = traceAgent(async (question: string) => { asked.push(question); await span("issue_refund", async () => "done", { type: "tool", input: ["ord_1"] }); }, { name: "refund" });
    const verdict = await runRerun({ ...agentFile(agent) });
    expect(verdict?.status).toBe("passed");
    expect(asked).toEqual(["refund ord_1"]);
    const root = sent.find((item) => item.spanType === "run_end");
    expect(root).toMatchObject({ traceName: "refund", metadata: { rerunOf: "run_old" } });
  });

  it("traces a function that is not traced yet as one run under the failed run's name", async () => {
    const verdict = await runRerun(agentFile(() => span("issue_refund", async () => "done", { type: "tool", input: ["ord_1"] })));
    expect(verdict?.status).toBe("passed");
    const root = sent.find((item) => !item.parentSpanId);
    expect(root).toMatchObject({ traceName: "refund", metadata: { rerunOf: "run_old" } });
    expect(new Set(sent.map((item) => item.runId)).size).toBe(1);
  });

  it("checks an agent that samples its runs away and gets its key from the command only", async () => {
    vi.stubEnv("UNCOIL_API_KEY", "");
    const options = agentFile(() => traceAgent(async () => { await span("issue_refund", async () => "done", { type: "tool", input: ["ord_1"] }); }, { sampleRate: 0 })());
    expect((await runRerun({ ...options, apiKey: KEY }))?.status).toBe("passed");
  });

  it("does not pass when the agent refunds another order than the one that failed", async () => {
    const other = agentFile(() => span("issue_refund", async () => "done", { type: "tool", input: ["ord_2"] }));
    expect((await runRerun(other))?.status).toBe("other_input");
    rows = [row('["ord_1"]', null, "run_old")];
    expect((await runRerunSet({ set: "Refund checks", target: other.target, cwd: other.cwd, out: () => {} }))?.rows[0].status).toBe("other_input");
    // What a model is sent may change with the fix, and a model call acts on nothing by itself.
    stepType = "llm_call";
    expect((await runRerun(other))?.status).toBe("passed");
  });

  it("does not run the agent without a yes", async () => {
    const agent = vi.fn();
    const options = agentFile(agent);
    // A file can start its agent while it loads, so it is not even loaded.
    writeFileSync(join(options.cwd, "agent.mjs"), "globalThis.testAgent();\n");
    expect(await runRerun({ ...options, confirm: async () => false })).toBeNull();
    expect(agent).not.toHaveBeenCalled();
  });

  it("refuses a request that was partly hidden, and offers the newest message when none was kept", async () => {
    const agent = vi.fn(async () => "done");
    rootInput = '["refund for [REDACTED_EMAIL]"]';
    await expect(runRerun({ ...agentFile(agent) })).rejects.toThrow("hidden or cut");
    // Nobody is there to look at the guess, so it is only offered.
    rootInput = "";
    await expect(runRerun({ ...agentFile(agent) })).rejects.toThrow("\"refund ord_1\"\nIf that is what your function takes, run this:\nnpx \"@uncoil.dev/sdk\" rerun run_old ./agent.mjs:refund --newest-message --yes\n");
    expect(agent).not.toHaveBeenCalled();
    await runRerun({ ...agentFile(agent), confirm: async () => true });
    expect(agent).toHaveBeenCalledWith("refund ord_1");
    await runRerun({ ...agentFile(agent), newestMessage: true });
    expect(agent).toHaveBeenCalledTimes(2);
    newest = "refund for [REDACTED_EMAIL]";
    await expect(runRerun({ ...agentFile(agent), newestMessage: true })).rejects.toThrow('hidden or cut. Say what to call your agent with:\n"refund for [REDACTED_EMAIL]"\nnpx "@uncoil.dev/sdk" rerun run_old ./agent.mjs:refund --input "the request"');
  });

  it("does not pass when the step gives the old error back as its answer, and shows what was answered", async () => {
    const answers = (output: unknown) => agentFile(async () => { await span("issue_refund", async () => output, { type: "tool", input: ["ord_1"] }); return "All done"; });
    const hidden = await runRerun(answers({ ok: false, error: stepError }));
    expect(hidden).toMatchObject({ status: "hidden_error", message: expect.stringContaining("issue_refund answered: {\"ok\":false") });
    const passed = await runRerun(answers({ refunded: 0 }));
    expect(passed?.status).toBe("passed");
    expect(passed?.message).toContain('issue_refund answered: {"refunded":0}\nYour agent answered: All done\nThis shows that the error is gone, not that the result is right.');
    expect((await runRerun(answers(null)))?.message).toContain("issue_refund answered nothing");
    // The answer is the recorded one, masked like any step, and on one line.
    const masked = await runRerun(agentFile(async () => { await span("issue_refund", async () => "ok", { type: "tool", input: ["ord_1"] }); return { to: "ann@example.com", text: "a\u001b[2J" }; }));
    expect(masked?.message).toContain("Your agent answered: ");
    expect(masked?.message).not.toMatch(/ann@example|\u001b/);
    const circular: Record<string, unknown> = { id: 1n };
    circular.self = circular;
    expect((await runRerun(agentFile(async () => { await span("issue_refund", async () => "ok", { type: "tool", input: ["ord_1"] }); return circular; })))?.status).toBe("passed");
    // Too short to tell it from a good answer.
    stepError = "not found";
    expect((await runRerun(answers({ "not found": [] })))?.status).toBe("passed");
  });

  const row = (input: string, expectedOutput: string | null = null, runId: string | null = null) => ({ input, expectedOutput, runId });
  const refund = (amount: number | null) => span("issue_refund", async () => { if (!amount) throw new Error("no amount"); }, { type: "tool", input: ["ord_1"] });

  it("runs every row of a saved set and judges each by what is known about it", async () => {
    rows = [row('["ord_1"]', null, "run_old"), row("skips", null, "run_old"), row("hides an error"), row("asks", "Which  order?"), row("asks", "Done"), row("crashes", null, "run_gone"), row("mail [REDACTED_EMAIL]")];
    busy = 1;
    const asked: unknown[] = [];
    const agent = async (request: string) => {
      asked.push(request);
      if (request === "ord_1") await refund(49);
      if (request === "hides an error") await refund(null).catch(() => {});
      if (request === "crashes") throw new TypeError("boom");
      return "which order?";
    };
    const { target, cwd, out } = agentFile(agent);
    const result = await runRerunSet({ set: "Refund checks", target, cwd, out });
    expect(result?.rows.map((item) => item.status)).toEqual(["passed", "not_reached", "failed", "passed", "other_answer", "failed", "not_run"]);
    expect(result?.passed).toBe(2);
    expect(result?.rows.map((item) => item.answerChecked)).toEqual([false, false, false, true, true, false, false]);
    expect(result?.rows[4].message).toContain("Expected: Done\nGot: which order?");
    expect(asked).toEqual(["ord_1", "skips", "hides an error", "asks", "asks", "crashes"]);
    const roots = sent.filter((item) => !item.parentSpanId && item.spanType === "run_end");
    expect(roots.map((item) => item.metadata?.rerunOf)).toEqual(["run_old", "run_old", undefined, undefined, undefined]);
  });

  it("never calls a row passed when it can't know what to check", async () => {
    rows = [row("a", null, "run_unread"), row("b", "Sent to [REDACTED_EMAIL]"), row("c", null, "run_gone"), row("d", "done", "run_gone")];
    const agent = vi.fn(async () => "done");
    const { target, cwd, out } = agentFile(agent);
    const result = await runRerunSet({ set: "Refund checks", target, cwd, out });
    expect(result?.rows.map((item) => item.status)).toEqual(["not_run", "not_run", "no_evidence", "passed"]);
    expect(result?.rows[2].message).toContain("no longer stored");
    expect(agent).toHaveBeenCalledTimes(2);
  });

  it("counts a failed step that every row records under the same run id of its own", async () => {
    rows = [row("a"), row("b")];
    const { target, cwd, out } = agentFile(async () => { toolCall({ runId: "job-1", toolName: "pay", errorType: "Error", errorMessage: "declined", latencyMs: 1 }); });
    const result = await runRerunSet({ set: "Refund checks", target, cwd, out });
    expect(result?.rows.map((item) => item.status)).toEqual(["failed", "failed"]);
    expect(result?.rows[1].message).toContain("pay failed");
  });

  it("asks once for the whole set, showing each call, and runs nothing without a yes", async () => {
    rows = [row("one"), row("two"), row("three")];
    const agent = vi.fn(), lines: string[] = [], questions: string[] = [];
    const { target, cwd } = agentFile(agent);
    expect(await runRerunSet({ set: "Refund checks", target, cwd, out: (line) => lines.push(line), confirm: async (question) => { questions.push(question); return false; } })).toBeNull();
    expect(questions).toEqual([expect.stringContaining("3 times")]);
    expect(lines).toEqual(['refund("one")', 'refund("two")', 'refund("three")']);
    expect(agent).not.toHaveBeenCalled();
  });

  it("says so when there is no such set or it is empty", async () => {
    const { target, cwd } = agentFile(vi.fn());
    await expect(runRerunSet({ set: "Secret", target, cwd })).rejects.toThrow('No test set called "Secret"');
    await expect(runRerunSet({ set: "Refund checks", target, cwd })).rejects.toThrow("is empty");
  });
});
