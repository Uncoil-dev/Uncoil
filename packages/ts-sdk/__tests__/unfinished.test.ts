import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UncoilClient, span, traceAgent } from "../src/index";
import { observation } from "../src/integrations/observation";
import { NOTE_AFTER_MS } from "../src/unfinished";

type Sent = Record<string, any>;
let sent: Sent[] = [];
const notes = () => sent.filter((step) => step.spanType === "unfinished");
const config = { apiKey: "uncoil_sk_live_eu_abcdefghijklmnop", sessionId: "s1", name: "agent" };
const client = () => new UncoilClient(config);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  sent = [];
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response("{}", { status: 200 });
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a step that hangs", () => {
  it("is named once while it is open, without its input, and not the steps around it", async () => {
    const run = traceAgent(async () => {
      await span("write_report", () => wait(NOTE_AFTER_MS * 3), { type: "tool", input: "private words" });
    }, config)();
    await pass(NOTE_AFTER_MS * 2);
    expect(sent).toHaveLength(1);
    await pass(NOTE_AFTER_MS);
    await run;
    await pass(10);
    const [note, step, root] = sent;
    expect(sent).toHaveLength(3);
    expect(note).toMatchObject({
      spanType: "unfinished", toolName: "write_report (not finished)", spanId: `${step.spanId}:unfinished`, runId: step.runId,
      parentSpanId: root.spanId, traceName: "agent", sessionId: "s1", createdAt: step.createdAt, metadata: { stepType: "tool" },
    });
    expect(JSON.stringify(note)).not.toContain("private words");
  });

  it("is not reported for an agent that keeps finishing steps", async () => {
    const run = traceAgent(async () => {
      for (let i = 0; i < 10; i++) await span("quick", () => wait(NOTE_AFTER_MS / 3));
    }, config)();
    await pass(NOTE_AFTER_MS * 4);
    await run;
    await pass(10);
    expect(sent).toHaveLength(11);
    expect(notes()).toEqual([]);
  });

  it("does not look like the end of the run when the agent is stuck in its own code", async () => {
    const run = traceAgent(async () => {
      await span("slow", () => wait(NOTE_AFTER_MS + 1));
      await wait(NOTE_AFTER_MS + 1);
    }, config)();
    await pass(NOTE_AFTER_MS * 3);
    await run;
    await pass(10);
    const root = sent.at(-1)!;
    expect(notes().map((note) => note.toolName)).toEqual(["slow (not finished)", "agent (not finished)"]);
    expect(notes()[1].parentSpanId).toBe(root.spanId);
  });

  it("names a wrapped model call, but not one that is only measured", async () => {
    observation("openai", "gpt-x", "private words", { client: client() });
    observation("mastra", "gpt-x", "", { client: client() }, { runId: "r1", unsent: true });
    await pass(NOTE_AFTER_MS * 2);
    expect(sent.map((step) => step.toolName)).toEqual(["openai.gpt-x (not finished)"]);
    expect(JSON.stringify(sent)).not.toContain("private words");
  });

  it("does not keep a finished script running", () => {
    vi.useRealTimers();
    const script = `const { span, UncoilClient } = require(${JSON.stringify(`${__dirname}/../dist/index.js`)});
      span("stuck", () => new Promise(() => {}), { client: new UncoilClient({ apiKey: "uncoil_sk_live_eu_abcdefghijklmnop" }) });`;
    expect(spawnSync(process.execPath, ["-e", script], { timeout: 10_000 }).status).toBe(0);
  });

  it.each([
    ["an uncaught error", 'setTimeout(() => { throw new Error("boom"); }, 20); await wait(5000);'],
    ["process.exit()", "process.exit(1);"],
    ["nothing left to do", "await new Promise(() => {});"],
  ])("is named when the process ends with %s", async (_how, code) => {
    vi.useRealTimers();
    const got: Sent[] = [];
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk)).on("end", () => { got.push(JSON.parse(body)); res.writeHead(202).end("{}"); });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const script = `const { span, traceAgent } = require(${JSON.stringify(`${__dirname}/../dist/index.js`)});
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      traceAgent(async () => {
        await span("search", async () => "ok", { type: "tool" });
        await span("charge_card", async () => { ${code} }, { type: "tool" });
      }, { name: "agent", apiKey: "${config.apiKey}", host: "http://127.0.0.1:${(server.address() as AddressInfo).port}" })();`;
    await new Promise((done) => spawn(process.execPath, ["-e", script], { stdio: "ignore" }).on("exit", done));
    server.close();
    expect(got.map((step) => step.toolName)).toContain("charge_card (not finished)");
  });
});
