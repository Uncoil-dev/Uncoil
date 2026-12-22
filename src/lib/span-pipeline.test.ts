import assert from "node:assert/strict";
import { register } from "node:module";
import test, { beforeEach } from "node:test";

// span-pipeline.ts imports path-aliased modules that plain Node cannot resolve,
// so a resolve hook swaps them for stubs that record calls on globalThis.
const stubs: Record<string, string> = {
  "convex/_generated/api": `
    export const api = {
      agentRuns: { upsertRunFromSpan: "agentRuns.upsertRunFromSpan" },
      sessions: { upsertFromSpan: "sessions.upsertFromSpan" },
    };`,
  "@/lib/convex": `
    export const getConvexClient = () => ({
      mutation: async (name, args) => {
        globalThis.__calls.push(["mutation", name, args]);
        if (globalThis.__conflicts > 0) {
          globalThis.__conflicts--;
          throw new Error('{"code":"OptimisticConcurrencyControlFailure","message":"Documents read from or written to the \\"agentRuns\\" table changed while this mutation was being run"}');
        }
        return { created: globalThis.__created };
      },
    });`,
  "@/lib/tinybird": `
    export const ingestSpan = async (row) => { globalThis.__calls.push(["ingest", row]); };`,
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

const g = globalThis as unknown as { __calls: unknown[][]; __created: boolean; __conflicts: number };
const { persistSpan } = await import("./span-pipeline.ts");
type Span = Parameters<typeof persistSpan>[0];

function makeSpan(overrides: Partial<Span> = {}): Span {
  return {
    spanId: "s1", runId: "r1", projectId: "p1", projectDocId: "doc1", spanType: "llm",
    input: "in", output: "out", latencyMs: 12, costUsd: 0.5, modelId: "m", toolName: "",
    metadata: { a: 1 }, parentSpanId: "", sessionId: "", endUserId: "", environment: "",
    release: "", tags: [], traceName: "", inputTokens: 1, outputTokens: 2, ttftMs: 3,
    retryCount: 0, errorType: "", errorMessage: "", isStreamChunk: false, streamSequence: 0,
    streamFinal: true, payloadFormat: "json", stackTrace: "", timedOut: false, timeoutMs: 0,
    createdAt: "2026-01-01T00:00:00.000Z", ...overrides,
  };
}

beforeEach(() => {
  g.__calls = [];
  g.__created = true;
  g.__conflicts = 0;
});

test("persistSpan retries a run or session write that lost a race with a parallel span", async () => {
  g.__conflicts = 2;
  const run = await persistSpan(makeSpan({ sessionId: "sess" }));
  assert.deepEqual(run, { created: true });
  const names = g.__calls.filter((c) => c[0] === "mutation").map((c) => c[1]);
  assert.deepEqual(names, ["agentRuns.upsertRunFromSpan", "agentRuns.upsertRunFromSpan", "agentRuns.upsertRunFromSpan", "sessions.upsertFromSpan"]);
});

test("persistSpan writes Tinybird before the run mutation and skips sessions without a sessionId", async () => {
  const run = await persistSpan(makeSpan());
  assert.deepEqual(run, { created: true });
  assert.deepEqual(g.__calls.map((c) => c[0] === "ingest" ? "ingest" : c[1]), ["ingest", "agentRuns.upsertRunFromSpan"]);
  const [, , args] = g.__calls[1] as [string, string, Record<string, unknown>];
  assert.equal(args.projectId, "doc1");
  assert.equal(args.modelId, "m");
  assert.equal(args.sessionId, undefined);
  assert.equal(args.environment, undefined);
});

test("persistSpan defaults missing optional fields in the Tinybird row", async () => {
  const sparse = makeSpan() as Record<string, unknown>;
  for (const k of ["attachments", "sessionId", "tags", "inputTokens", "isStreamChunk", "streamFinal", "payloadFormat", "timedOut"]) delete sparse[k];
  await persistSpan(sparse as Span);
  const row = g.__calls[0][1] as Record<string, unknown>;
  assert.equal(row.attachments, "[]");
  assert.equal(row.sessionId, "");
  assert.deepEqual(row.tags, []);
  assert.equal(row.inputTokens, 0);
  assert.equal(row.isStreamChunk, false);
  assert.equal(row.streamFinal, true);
  assert.equal(row.payloadFormat, "json");
  assert.equal(row.timedOut, false);
});

test("persistSpan upserts the session with a status derived from the span type", async () => {
  const cases: Array<[string, string]> = [["error", "failed"], ["run_end", "completed"], ["llm", "running"]];
  for (const [spanType, status] of cases) {
    g.__calls = [];
    await persistSpan(makeSpan({ spanType, sessionId: "sess", tags: ["t"] }));
    const call = g.__calls.find((c) => c[1] === "sessions.upsertFromSpan") as [string, string, Record<string, unknown>];
    assert.equal(call[2].status, status);
    assert.equal(call[2].sessionId, "sess");
    assert.deepEqual(call[2].tags, ["t"]);
    assert.equal(call[2].endUserId, undefined);
  }
});

test("persistSpan passes the new-trace flag from the run upsert and returns the run", async () => {
  g.__created = false;
  const run = await persistSpan(makeSpan({ sessionId: "sess" }));
  assert.deepEqual(run, { created: false });
  const call = g.__calls.find((c) => c[1] === "sessions.upsertFromSpan") as [string, string, Record<string, unknown>];
  assert.equal(call[2].isNewTrace, false);
});

test("persistSpan tells the run when a step failed or timed out without being an error step", async () => {
  await persistSpan(makeSpan({ spanType: "tool_call", errorType: "HTTPError" }));
  await persistSpan(makeSpan({ spanType: "tool_call", timedOut: true }));
  await persistSpan(makeSpan({ spanType: "tool_call" }));
  const failed = g.__calls.filter((c) => c[1] === "agentRuns.upsertRunFromSpan").map((c) => (c[2] as { stepFailed?: boolean }).stepFailed);
  assert.deepEqual(failed, [true, true, undefined]);
});

test("persistSpan says when a failed step closes its run, so the failure inside it is not counted twice", async () => {
  await persistSpan(makeSpan({ spanType: "error", parentSpanId: "" }));
  await persistSpan(makeSpan({ spanType: "error", parentSpanId: "root" }));
  await persistSpan(makeSpan({ spanType: "run_end", parentSpanId: "" }));
  const closes = g.__calls.filter((c) => c[1] === "agentRuns.upsertRunFromSpan").map((c) => (c[2] as { closesRun?: boolean }).closesRun);
  assert.deepEqual(closes, [true, undefined, undefined]);
});

test("persistSpan gives the run an OpenTelemetry root span's start, because that span is stamped with its end", async () => {
  await persistSpan(makeSpan({ spanType: "run_end", parentSpanId: "", metadata: { otelSpanType: "agent" }, createdAt: "2026-01-01T00:00:10.000Z", latencyMs: 4000 }));
  await persistSpan(makeSpan({ spanType: "error", parentSpanId: "root", metadata: { otelSpanType: "tool_call" }, createdAt: "2026-01-01T00:00:10.000Z", latencyMs: 4000 }));
  await persistSpan(makeSpan({ spanType: "run_end", parentSpanId: "", createdAt: "2026-01-01T00:00:10.000Z", latencyMs: 4000 }));
  const starts = g.__calls.filter((c) => c[1] === "agentRuns.upsertRunFromSpan").map((c) => (c[2] as { createdAt: string }).createdAt);
  assert.deepEqual(starts, ["2026-01-01T00:00:06.000Z", "2026-01-01T00:00:10.000Z", "2026-01-01T00:00:10.000Z"]);
});

test("persistSpan tells the run when a step went well, and not for one that carries any error", async () => {
  await persistSpan(makeSpan({ spanType: "tool_call" }));
  await persistSpan(makeSpan({ spanType: "tool_call", errorType: "HTTPError" }));
  await persistSpan(makeSpan({ spanType: "tool_call", errorMessage: "no luck" }));
  await persistSpan(makeSpan({ spanType: "tool_call", timedOut: true }));
  await persistSpan(makeSpan({ spanType: "error" }));
  const well = g.__calls.filter((c) => c[1] === "agentRuns.upsertRunFromSpan").map((c) => (c[2] as { stepWentWell?: boolean }).stepWentWell);
  assert.deepEqual(well, [true, undefined, undefined, undefined, undefined]);
});

test("persistSpan passes the guard primitive of a guard_stop step to the run, and nothing for other spans", async () => {
  await persistSpan(makeSpan({ toolName: "guard_stop", metadata: { primitive: "loop_stop" } }));
  await persistSpan(makeSpan({ toolName: "guard_stop", metadata: { primitive: "bogus" } }));
  await persistSpan(makeSpan({ toolName: "search", metadata: { primitive: "cost_cap" } }));
  const guards = g.__calls.filter((c) => c[1] === "agentRuns.upsertRunFromSpan").map((c) => (c[2] as { guardStop?: string }).guardStop);
  assert.deepEqual(guards, ["loop_stop", undefined, undefined]);
});
