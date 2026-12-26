import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";

// inngest-functions.ts imports path-aliased modules that plain Node cannot resolve,
// so a resolve hook swaps them for stubs.
const stubs: Record<string, string> = {
  "convex/_generated/api": `export const api = { alerts: { createFromServer: "alerts.createFromServer" } };`,
  "@/lib/convex": `export const getConvexClient = () => ({});`,
  "@/lib/inngest": `export const inngest = { createFunction: (config, handler) => ({ config, handler }), send: async (event) => {
    const sends = (globalThis.__sends ??= { sent: [], failNext: false });
    if (sends.failNext) { sends.failNext = false; throw new Error("inngest unavailable"); }
    sends.sent.push(event);
  } };`,
  "@/lib/tinybird": `export const ingestEvaluationScore = async () => {};
    export const getStoredSpanText = async (projectId, runId, spanId) => ({ input: "stored input of " + spanId, output: "stored output", metadata: "{\\"k\\":1}", tags: ["a"] });`,
  "@/lib/judge-run": `export const readJudgeRun = async (projectId, runId, spanId) => ({ run: { conversation: "", steps: [{ tool: "refund", input: "", output: runId + "/" + spanId }] } });
    export const reportWrongAnswer = async (...args) => { (globalThis.__wrong ??= []).push(args); };`,
  "@/lib/ingest-cache": `export const noEvaluatorsCache = new Map(); export const noWholeRunCheckCache = new Map();`,
  "@/lib/project-llm": `export class ConnectionNotCheckedError extends Error {}
    const lookups = (globalThis.__lookups ??= { failOnce: true });
    export const getProjectLlm = async (_convex, projectId) => { if (projectId === "flaky-project" && lookups.failOnce) { lookups.failOnce = false; throw new ConnectionNotCheckedError("no answer"); } if (projectId === "broken-key-project") throw new Error("can't open"); return projectId === "own-key-project" || projectId === "flaky-project" ? { apiKey: "own-key", baseUrl: "https://models.example.com/v1", model: "small-judge", provider: "openrouter" } : null; };`,
  "@/lib/span-pipeline": `
    const calls = (globalThis.__spanWrites ??= { rows: 0, runs: 0, sessions: 0, failRunOnce: false });
    export const storeSpanRow = async () => { calls.rows++; };
    export const recordRunSummary = async () => {
      if (calls.failRunOnce) { calls.failRunOnce = false; throw new Error("convex unavailable"); }
      calls.runs++;
      return { created: true };
    };
    export const recordSessionSummary = async () => { calls.sessions++; };`,
  "@/lib/retention-job": `export const runRetention = async () => ({});`,
  "@/lib/job-health": `export const recordJobRun = async () => {};`,
  "@/lib/crash-report": `export const reportHandledError = async (where, error) => { (globalThis.__reported ??= []).push({ where, message: error.message }); };`,
};
const hooks = `
  const stubs = ${JSON.stringify(stubs)};
  export async function resolve(specifier, context, next) {
    if (specifier in stubs) {
      return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    }
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));

type Handler = (ctx: { attempt?: number; event: { data: unknown }; step: { run: (id: string, fn: () => Promise<unknown>) => Promise<unknown>; sleep?: (id: string, time: string) => Promise<void> } }) => Promise<unknown>;
const { processSpan } = (await import("./inngest-functions.ts")) as unknown as { processSpan: { handler: Handler; config: { id: string; concurrency?: { limit: number; key: string } } } };
const spanWrites = (globalThis as unknown as { __spanWrites: { rows: number; runs: number; sessions: number; failRunOnce: boolean } }).__spanWrites;
const step = { run: (_id: string, fn: () => Promise<unknown>) => fn(), sleep: async () => {} };

test("retrying a span after the Convex write failed does not store the ClickHouse row or the run cost twice", async () => {
  Object.assign(spanWrites, { rows: 0, runs: 0, sessions: 0, failRunOnce: true });
  // Mirrors Inngest: a step that already succeeded is replayed from memory when the function is retried.
  const memo = new Map<string, unknown>();
  const durableStep = { run: async (id: string, fn: () => Promise<unknown>) => {
    if (!memo.has(id)) memo.set(id, await fn());
    return memo.get(id);
  } };
  const event = { data: { spanId: "s1", runId: "run-3", projectDocId: "p1", spanType: "llm_call", sessionId: "sess-1" } };

  await assert.rejects(processSpan.handler({ event, step: durableStep }), /convex unavailable/);
  await processSpan.handler({ event, step: durableStep });

  assert.deepEqual({ rows: spanWrites.rows, runs: spanWrites.runs, sessions: spanWrites.sessions }, { rows: 1, runs: 1, sessions: 1 });
});

test("processSpan limits concurrent runs per project and keeps its id", () => {
  assert.equal(processSpan.config.id, "process-span");
  assert.deepEqual(processSpan.config.concurrency, { limit: 5, key: "event.data.projectDocId" });
});

test("span and alert jobs that run out of retries land in the owner's error digest", async () => {
  const mod = (await import("./inngest-functions.ts")) as unknown as Record<string, { config: { onFailure?: (ctx: { error: Error }) => Promise<void> } }>;
  await mod.processSpan.config.onFailure?.({ error: new Error("clickhouse down") });
  await mod.processAlert.config.onFailure?.({ error: new Error("slack 500") });
  assert.deepEqual((globalThis as unknown as { __reported: unknown[] }).__reported, [
    { where: "background job process-span failed after retries", message: "clickhouse down" },
    { where: "background job process-alert failed after retries", message: "slack 500" },
  ]);
});

test("the online evaluation call to Convex is bounded by a timeout", async () => {
  const env = process.env;
  const realFetch = globalThis.fetch;
  let signal: AbortSignal | null | undefined;
  process.env = { ...env, NEXT_PUBLIC_CONVEX_URL: "https://example.convex.site", EVALUATION_INTERNAL_SECRET: "fake-secret" };
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => { signal = init?.signal; return new Response(JSON.stringify({ noEvaluators: false }), { status: 200 }); }) as typeof fetch;
  try {
    await processSpan.handler({ event: { data: { spanId: "s2", runId: "run-4", projectDocId: "p-timeout", spanType: "llm_call", persisted: true } }, step });
  } finally {
    globalThis.fetch = realFetch;
    process.env = env;
  }
  assert.ok(signal, "fetch was called with an abort signal");
});

async function runEvaluation(status: number, runId: string) {
  const env = process.env;
  const realFetch = globalThis.fetch;
  const realError = console.error;
  const logged: unknown[][] = [];
  process.env = { ...env, NEXT_PUBLIC_CONVEX_URL: "https://example.convex.site", EVALUATION_INTERNAL_SECRET: "fake-secret" };
  globalThis.fetch = (async () => new Response("{}", { status })) as typeof fetch;
  console.error = (...args: unknown[]) => { logged.push(args); };
  try {
    await processSpan.handler({ event: { data: { spanId: "s5", runId, projectDocId: `p-${runId}`, spanType: "llm_call", persisted: true } }, step });
    return { threw: false, logged };
  } catch {
    return { threw: true, logged };
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
    process.env = env;
  }
}

test("a failed online evaluation is logged with the run id and retried only when the server failed", async () => {
  const serverError = await runEvaluation(503, "run-503");
  assert.equal(serverError.threw, true);
  assert.match(JSON.stringify(serverError.logged), /run-503/);

  // 409: a connection was added while the project was remembered as having none, so the step is sent again with it.
  assert.equal((await runEvaluation(409, "run-409")).threw, true);

  const clientError = await runEvaluation(400, "run-400");
  assert.equal(clientError.threw, false);
  assert.match(JSON.stringify(clientError.logged), /run-400/);
});

test("a project's own model connection is sent with the online evaluation call, and left out when there is none", async () => {
  const env = process.env;
  process.env = { ...env, NEXT_PUBLIC_CONVEX_URL: "https://example.convex.site", EVALUATION_INTERNAL_SECRET: "test-secret" };
  const realFetch = globalThis.fetch;
  const judges: unknown[] = [];
  const unusable: unknown[] = [];
  globalThis.fetch = (async (_url: string, init?: RequestInit) => { const body = JSON.parse(String(init?.body)); judges.push(body.judge); unusable.push(body.judgeUnusable); return Response.json({ results: [] }); }) as typeof fetch;
  try {
    for (const projectDocId of ["own-key-project", "plain-project", "broken-key-project", "broken-key-project"]) {
      await processSpan.handler({ event: { data: { spanId: "s1", runId: "run-own", projectDocId, spanType: "llm_call", persisted: true } }, step });
    }
  } finally {
    globalThis.fetch = realFetch;
    process.env = env;
  }
  assert.deepEqual(judges, [{ apiKey: "own-key", baseUrl: "https://models.example.com/v1", model: "small-judge", provider: "openrouter" }, undefined, undefined, undefined]);
  // Reported on every step: a connection that can't be opened is never remembered as "no connection".
  assert.deepEqual(unusable, [undefined, undefined, true, true]);
});

test("a failed connection lookup is tried again, not reported as a connection that can't be used", async () => {
  const env = process.env;
  process.env = { ...env, NEXT_PUBLIC_CONVEX_URL: "https://example.convex.site", EVALUATION_INTERNAL_SECRET: "test-secret" };
  const realFetch = globalThis.fetch;
  const bodies: Array<{ judge?: { apiKey: string }; judgeUnusable?: boolean; readsConnectionAgain?: boolean }> = [];
  // Convex refuses a step for a project with a connection when the step says nothing about it.
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    bodies.push(body);
    return body.judge || body.judgeUnusable ? Response.json({ alerts: [], results: [] }) : Response.json({ code: "own_connection" }, { status: 409 });
  }) as typeof fetch;
  const run = (attempt = 0) => processSpan.handler({ attempt, event: { data: { spanId: "s1", runId: "run-flaky", projectDocId: "flaky-project", spanType: "llm_call", persisted: true } }, step });
  try {
    await assert.rejects(run());
    await run(3);
  } finally {
    globalThis.fetch = realFetch;
    process.env = env;
  }
  // On the last try Convex skips the AI checks instead of refusing the step again.
  assert.deepEqual(bodies.map((body) => [body.judge?.apiKey, body.judgeUnusable, body.readsConnectionAgain]), [[undefined, undefined, true], ["own-key", undefined, false]]);
});

test("the online evaluation call goes to the Convex HTTP actions host, not the client host", async () => {
  const env = process.env;
  const realFetch = globalThis.fetch;
  const urls: string[] = [];
  process.env = { ...env, NEXT_PUBLIC_CONVEX_URL: "https://example-123.eu-west-1.convex.cloud", NEXT_PUBLIC_CONVEX_SITE_URL: "", EVALUATION_INTERNAL_SECRET: "test-secret" };
  globalThis.fetch = (async (url: string) => { urls.push(String(url)); return Response.json({ results: [] }); }) as typeof fetch;
  try {
    await processSpan.handler({ event: { data: { spanId: "s6", runId: "run-site", projectDocId: "p-site", spanType: "llm_call", persisted: true } }, step });
  } finally {
    globalThis.fetch = realFetch;
    process.env = env;
  }
  assert.deepEqual(urls, ["https://example-123.eu-west-1.convex.site/evaluation/online"]);
});

test("an explicit site URL wins over the client URL, without its trailing slash", async () => {
  const { convexSiteUrl } = await import("./convex-site-url.ts");
  assert.equal(convexSiteUrl({ NEXT_PUBLIC_CONVEX_URL: "http://127.0.0.1:3210", NEXT_PUBLIC_CONVEX_SITE_URL: "http://127.0.0.1:3211/" }), "http://127.0.0.1:3211");
});

test("a finished run is graded with its steps, after its last ones had time to arrive, and a wrong answer is reported", async () => {
  const env = process.env;
  const realFetch = globalThis.fetch;
  const order: string[] = [];
  const bodies: Array<{ run?: { steps: Array<{ output: string }> } }> = [];
  process.env = { ...env, NEXT_PUBLIC_CONVEX_SITE_URL: "https://example.convex.site", EVALUATION_INTERNAL_SECRET: "test-secret" };
  globalThis.fetch = (async (_url: string, init?: RequestInit) => { order.push("graded"); bodies.push(JSON.parse(String(init?.body))); return Response.json({ results: [{ status: "failed", looksWrong: "The refund was refused." }], readsRun: !String(init?.body).includes("p-other") }); }) as typeof fetch;
  const waiting = { ...step, sleep: async () => { order.push("waited"); } };
  try {
    await processSpan.handler({ event: { data: { spanId: "end", runId: "run-end", projectDocId: "p-end", spanType: "run_end", persisted: true } }, step: waiting });
    await processSpan.handler({ event: { data: { spanId: "s1", runId: "run-end", projectDocId: "p-end", spanType: "llm_call", persisted: true } }, step: waiting });
    // A project whose checks never read the run is asked once, then its runs are neither read nor waited for.
    for (const spanId of ["o1", "o2"]) await processSpan.handler({ event: { data: { spanId, runId: "run-other", projectDocId: "p-other", spanType: "run_end", persisted: true } }, step: waiting });
  } finally {
    globalThis.fetch = realFetch;
    process.env = env;
  }
  assert.deepEqual(order, ["waited", "graded", "graded", "waited", "graded", "graded"]);
  assert.deepEqual(bodies.map((body) => body.run?.steps[0]?.output), ["run-end/end", undefined, "run-other/o1", undefined]);
  assert.deepEqual((globalThis as unknown as { __wrong: unknown[] }).__wrong[0], ["p-end", "run-end", "The refund was refused."]);
});

test("a failed-run alert carries the step's own error, so the failure email can show it", async () => {
  const sends = (globalThis as unknown as { __sends: { sent: { data: { message: string } }[]; failNext: boolean } }).__sends ??= { sent: [], failNext: false };
  Object.assign(sends, { sent: [], failNext: false });
  const env = process.env;
  process.env = { ...env, NEXT_PUBLIC_CONVEX_URL: "", EVALUATION_INTERNAL_SECRET: "" };
  try {
    await processSpan.handler({ event: { data: { spanId: "s9", runId: "run-9", projectDocId: "p9", spanType: "error", toolName: "rerun_task", errorType: "WarehouseError", errorMessage: "Warehouse PLANT_WH is suspended", persisted: true } }, step });
  } finally {
    process.env = env;
  }
  assert.equal(sends.sent.at(-1)?.data.message, "WarehouseError: Warehouse PLANT_WH is suspended");
});

test("a failed-run alert hides a password before the text is cut, and keeps the reason", async () => {
  const sends = (globalThis as unknown as { __sends: { sent: { data: { message: string } }[]; failNext: boolean } }).__sends;
  const filler = "retry ".repeat(78);
  await processSpan.handler({ event: { data: { spanId: "s10", runId: "run-10", projectDocId: "p10", spanType: "error", errorType: "AuthError", errorMessage: `${filler}password=Hunter2Blue9Sky4Lamp7River3Stone8`, persisted: true } }, step });
  const message = String(sends.sent.at(-1)?.data.message);
  assert.match(message, /^AuthError: retry retry/);
  assert.doesNotMatch(message, /Hunter2/);
  assert.ok(message.length <= 500);
});

test("a slim follow-up event is graded on the span text read back from storage", async () => {
  const env = process.env;
  const realFetch = globalThis.fetch;
  let body: Record<string, unknown> = {};
  process.env = { ...env, NEXT_PUBLIC_CONVEX_SITE_URL: "https://example.convex.site", EVALUATION_INTERNAL_SECRET: "test-secret" };
  globalThis.fetch = (async (_url: string, init?: RequestInit) => { body = JSON.parse(String(init?.body)); return Response.json({ results: [] }); }) as typeof fetch;
  try {
    await processSpan.handler({ event: { data: { spanId: "s10", runId: "run-10", projectDocId: "p-slim", spanType: "llm_call", persisted: true } }, step });
  } finally {
    globalThis.fetch = realFetch;
    process.env = env;
  }
  assert.deepEqual({ input: body.input, output: body.output, metadata: body.metadata, tags: body.tags }, { input: "stored input of s10", output: "stored output", metadata: '{"k":1}', tags: ["a"] });
});
