import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { argumentsFrom, judgeRerun, runRerun, type RecordedStep } from "../src/rerun";
import { span, traceAgent } from "../src/index";

const KEY = "uncoil_sk_live_test_rerun";
const FAILED_RUN = { run: { status: "failed", name: "refund" }, failure: { stepName: "issue_refund" } };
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

  it("names the other step when the run now fails somewhere else", () => {
    const verdict = judgeRerun("issue_refund", [step("issue_refund", 0), step("send_email", 20, "no address")], new Error("no address"));
    expect(verdict.status).toBe("other_failure");
    expect(verdict.message).toContain("issue_refund works now, but the run failed at another step: send_email failed.");
  });
});

it("reads a recorded call back as its arguments", () => {
  expect(argumentsFrom('["refund ord_1",{"dryRun":true}]')).toEqual(["refund ord_1", { dryRun: true }]);
  expect(argumentsFrom("refund ord_1")).toEqual(["refund ord_1"]);
});

describe("runRerun", () => {
  let server: Server, host: string, sent: Record<string, any>[], rootInput: string;
  beforeEach(async () => {
    sent = [];
    rootInput = '["refund ord_1"]';
    server = createServer((request, response) => {
      let body = "";
      request.on("data", (part) => { body += part; });
      request.on("end", () => {
        if (request.method === "POST") sent.push(...[JSON.parse(body)].flat());
        const spans = [{ parentSpanId: null, input: rootInput }, { parentSpanId: "root", input: '[{"role":"user","content":"refund ord_0"},{"role":"assistant","content":"Done"},{"role":"user","content":"refund ord_1"}]' }];
        response.setHeader("content-type", "application/json");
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
    const agent = traceAgent(async (question: string) => { asked.push(question); await span("issue_refund", async () => "done", { type: "tool" }); }, { name: "refund" });
    const verdict = await runRerun({ ...agentFile(agent) });
    expect(verdict?.status).toBe("passed");
    expect(asked).toEqual(["refund ord_1"]);
    const root = sent.find((item) => item.spanType === "run_end");
    expect(root).toMatchObject({ traceName: "refund", metadata: { rerunOf: "run_old" } });
  });

  it("traces a function that is not traced yet as one run under the failed run's name", async () => {
    const verdict = await runRerun(agentFile(() => span("issue_refund", async () => "done", { type: "tool" })));
    expect(verdict?.status).toBe("passed");
    const root = sent.find((item) => !item.parentSpanId);
    expect(root).toMatchObject({ traceName: "refund", metadata: { rerunOf: "run_old" } });
    expect(new Set(sent.map((item) => item.runId)).size).toBe(1);
  });

  it("checks an agent that samples its runs away and gets its key from the command only", async () => {
    vi.stubEnv("UNCOIL_API_KEY", "");
    const options = agentFile(() => traceAgent(async () => { await span("issue_refund", async () => "done", { type: "tool" }); }, { sampleRate: 0 })());
    expect((await runRerun({ ...options, apiKey: KEY }))?.status).toBe("passed");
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
    await expect(runRerun({ ...agentFile(agent) })).rejects.toThrow('--input "refund ord_1"');
    expect(agent).not.toHaveBeenCalled();
    await runRerun({ ...agentFile(agent), confirm: async () => true });
    expect(agent).toHaveBeenCalledWith("refund ord_1");
  });
});
