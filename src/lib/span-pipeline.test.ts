import assert from "node:assert/strict";
import { register } from "node:module";
import test, { beforeEach } from "node:test";

// span-pipeline.ts imports path-aliased modules that plain Node cannot resolve,
// so a resolve hook swaps them for stubs that record calls on globalThis.
const stubs: Record<string, string> = {
  "convex/_generated/api": `
    export const api = {
      agentRuns: { upsertRunFromSpan: "agentRuns.upsertRunFromSpan", upsertRunsFromSpans: "agentRuns.upsertRunsFromSpans" },
      sessions: { upsertFromSpan: "sessions.upsertFromSpan", upsertFromSpans: "sessions.upsertFromSpans" },
    };`,
  "@/lib/convex": `
    export const getConvexClient = () => ({
      mutation: async (name, args) => {
        globalThis.__calls.push(["mutation", name, args]);
        if (globalThis.__hangAt && name.startsWith(globalThis.__hangAt)) await new Promise(() => {});
        const failSession = name.startsWith("sessions.") && globalThis.__failSession > 0;
        if (globalThis.__conflicts > 0 || failSession) {
          if (failSession) globalThis.__failSession--; else globalThis.__conflicts--;
          throw new Error('{"code":"OptimisticConcurrencyControlFailure","message":"Documents read from or written to the \\"agentRuns\\" table changed while this mutation was being run"}');
        }
        if (globalThis.__poison && JSON.stringify(args).includes(globalThis.__poison)) throw new Error("Server Error");
        if (name === "agentRuns.upsertRunsFromSpans") return args.steps.map((_, index) => globalThis.__created && index === 0);
        return { created: globalThis.__created };
      },
    });`,
  "@/lib/redis-cache": `
    const values = new Map();
    export const getStrings = async (keys) => keys.map((key) => globalThis.__noRedis ? null : values.get(key) ?? null);
    export const setStrings = async (entries) => { for (const [key, value] of entries) values.set(key, value); };`,
  "@/lib/tinybird": `
    export const ingestSpan = async (row) => { globalThis.__calls.push(["ingest", row]); if (globalThis.__failRow) throw new Error("storage down"); };
    export const ingestSpanRows = async (rows) => { if (!rows.length) return; globalThis.__calls.push(["ingest", rows]); if (globalThis.__failRow) throw new Error("storage down"); if (rows.some((row) => row.spanId.startsWith("refused"))) throw new Error("cannot parse", { cause: 400 }); };`,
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

const g = globalThis as unknown as { __calls: unknown[][]; __created: boolean; __conflicts: number; __failSession: number; __failRow: boolean; __hangAt: string; __poison: string; __noRedis: boolean };
const { persistArrivingSpan, persistSpan, persistSpans } = await import("./span-pipeline.ts");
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
  g.__failSession = 0;
  g.__failRow = false;
});

test("persistSpan retries a run or session write that lost a race with a parallel span", async () => {
  g.__conflicts = 2;
  const run = await persistSpan(makeSpan({ sessionId: "sess" }));
  assert.deepEqual(run, { created: true });
  const names = g.__calls.filter((c) => c[0] === "mutation").map((c) => c[1]);
  assert.deepEqual(names, ["agentRuns.upsertRunFromSpan", "agentRuns.upsertRunFromSpan", "agentRuns.upsertRunFromSpan", "sessions.upsertFromSpan"]);
});

test("persistSpan saves the row once when the run write fails and the span is sent again", async () => {
  g.__conflicts = 4;
  const span = makeSpan({ spanId: "retry-run", sessionId: "sess" });
  await assert.rejects(persistSpan(span));
  await persistSpan(span);
  assert.equal(g.__calls.filter((c) => c[0] === "ingest").length, 1);
  assert.deepEqual(g.__calls.slice(-2).map((c) => c[1]), ["agentRuns.upsertRunFromSpan", "sessions.upsertFromSpan"]);
});

test("persistSpan does not add the cost to the run again when only the session write failed", async () => {
  const span = makeSpan({ spanId: "retry-session", sessionId: "sess" });
  g.__failSession = 4;
  await assert.rejects(persistSpan(span));
  g.__calls = [];
  g.__created = false;
  assert.deepEqual(await persistSpan(span), { created: true });
  assert.deepEqual(g.__calls.map((c) => c[1]), ["sessions.upsertFromSpan"]);
  assert.equal((g.__calls[0][2] as { isNewTrace: boolean }).isNewTrace, true);
});

test("persistSpan saves the row again when saving it is what failed", async () => {
  const span = makeSpan({ spanId: "retry-row" });
  g.__failRow = true;
  await assert.rejects(persistSpan(span));
  g.__failRow = false;
  await persistSpan(span);
  assert.equal(g.__calls.filter((c) => c[0] === "ingest").length, 2);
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

test("persistSpan says whether a failed step closes its run", async () => {
  await persistSpan(makeSpan({ spanType: "error", parentSpanId: "" }));
  await persistSpan(makeSpan({ spanType: "error", parentSpanId: "root" }));
  await persistSpan(makeSpan({ spanType: "error", parentSpanId: "root", insideRun: true }));
  await persistSpan(makeSpan({ spanType: "run_end", parentSpanId: "" }));
  const closes = g.__calls.filter((c) => c[1] === "agentRuns.upsertRunFromSpan").map((c) => (c[2] as { closesRun?: boolean }).closesRun);
  assert.deepEqual(closes, [true, undefined, false, undefined]);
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

test("persistSpan tells the run when a step's cost is not known, and not for a free or listed one", async () => {
  await persistSpan(makeSpan({ metadata: { costSource: "none" } }));
  await persistSpan(makeSpan({ metadata: { costSource: "list" } }));
  await persistSpan(makeSpan({ metadata: {} }));
  const unknown = g.__calls.filter((c) => c[1] === "agentRuns.upsertRunFromSpan").map((c) => (c[2] as { costUnknown?: boolean }).costUnknown);
  assert.deepEqual(unknown, [true, undefined, undefined]);
});

test("persistSpan treats a failed orchestrate() try as proof that the SDK keeps its run", async () => {
  const metadata = { orchestrationError: true };
  await persistSpan(makeSpan({ spanType: "llm_call", errorType: "Error", errorMessage: "model down", metadata }));
  await persistSpan(makeSpan({ spanType: "error", errorType: "Error", errorMessage: "model down", metadata }));
  const sent = g.__calls.filter((c) => c[1] === "agentRuns.upsertRunFromSpan").map((c) => c[2] as { stepWentWell?: boolean; stepFailed?: boolean });
  assert.deepEqual(sent.map((c) => [c.stepFailed, c.stepWentWell]), [[true, true], [true, undefined]]);
});

test("persistSpan passes the guard primitive of a guard_stop step to the run, and nothing for other spans", async () => {
  await persistSpan(makeSpan({ toolName: "guard_stop", metadata: { primitive: "loop_stop" } }));
  await persistSpan(makeSpan({ toolName: "guard_stop", metadata: { primitive: "bogus" } }));
  await persistSpan(makeSpan({ toolName: "search", metadata: { primitive: "cost_cap" } }));
  const guards = g.__calls.filter((c) => c[1] === "agentRuns.upsertRunFromSpan").map((c) => (c[2] as { guardStop?: string }).guardStop);
  assert.deepEqual(guards, ["loop_stop", undefined, undefined]);
});

/** What was written, in order: the span ids of each insert and mutation. */
const written = () => g.__calls.map((call) => call[0] === "ingest"
  ? ["rows", ...(call[1] as Span[]).map((row) => row.spanId)]
  : [String(call[1]).split(".")[0], ...(call[2] as { steps: { spanId: string }[] }).steps.map((step) => step.spanId)]);

test("persistSpans stores a group with one insert, one run write and one session write", async () => {
  const stored: string[] = [];
  await persistSpans([makeSpan({ spanId: "g1", sessionId: "sess" }), makeSpan({ spanId: "g2" }), makeSpan({ spanId: "g3", sessionId: "sess" })], (span) => stored.push(span.spanId));
  assert.deepEqual(written(), [["rows", "g1", "g2", "g3"], ["agentRuns", "g1", "g2", "g3"], ["sessions", "g1", "g3"]]);
  assert.deepEqual((g.__calls[2][2] as { steps: { isNewTrace: boolean }[] }).steps.map((step) => step.isNewTrace), [true, false]);
  assert.deepEqual(stored, ["g1", "g2", "g3"]);
});

test("persistSpans tries again when the group lost a race with other writes to the same rows", async () => {
  g.__conflicts = 6;
  await persistSpans([makeSpan({ spanId: "race" })]);
  assert.deepEqual(written(), [["rows", "race"], ...Array(7).fill(["agentRuns", "race"])]);
});

test("persistSpans continues where a failed run or session write left off, also in a group with new spans", async () => {
  const first = makeSpan({ spanId: "half", sessionId: "sess" });
  const fresh = makeSpan({ spanId: "fresh", sessionId: "sess" });
  const stored: string[] = [];
  g.__conflicts = 10;
  await assert.rejects(persistSpans([first], (span) => stored.push(span.spanId)));
  assert.deepEqual(stored, ["half"]);
  g.__calls = [];
  g.__failSession = 10;
  await assert.rejects(persistSpans([first]));
  assert.deepEqual(written().slice(0, 2), [["agentRuns", "half"], ["sessions", "half"]]);
  g.__calls = [];
  g.__created = false;
  await persistSpans([first, fresh]);
  assert.deepEqual(written(), [["rows", "fresh"], ["agentRuns", "fresh"], ["sessions", "half", "fresh"]]);
  assert.deepEqual((g.__calls[2][2] as { steps: { isNewTrace: boolean }[] }).steps.map((step) => step.isNewTrace), [true, false]);
});

test("persistSpans saves nothing of a group whose rows failed, and all of it on the retry", async () => {
  const group = [makeSpan({ spanId: "f1" }), makeSpan({ spanId: "f2" })];
  g.__failRow = true;
  await assert.rejects(persistSpans(group, () => assert.fail("no row was saved")));
  g.__failRow = false;
  g.__calls = [];
  await persistSpans(group);
  assert.deepEqual(written(), [["rows", "f1", "f2"], ["agentRuns", "f1", "f2"]]);
});

test("persistSpans saves the rest of a group one by one when storage refuses a value, and returns the refused span", async () => {
  const bad = makeSpan({ spanId: "refused", sessionId: "sess" });
  const refused = await persistSpans([makeSpan({ spanId: "ok1", sessionId: "sess" }), bad, makeSpan({ spanId: "ok2" })]);
  assert.deepEqual([...refused.keys()], [bad]);
  assert.deepEqual(written(), [["rows", "ok1", "refused", "ok2"], ["rows", "ok1"], ["rows", "refused"], ["rows", "ok2"], ["agentRuns", "ok1", "ok2"], ["sessions", "ok1"]]);
});

test("rows hold whole numbers that fit their column, whatever the sender gave", async () => {
  await persistSpans([makeSpan({ spanId: "numbers", ttftMs: 12.5, inputTokens: -1, outputTokens: NaN, retryCount: 70_000, timeoutMs: 1e12, latencyMs: 1e12 })]);
  const [row] = g.__calls[0][1] as Span[];
  assert.deepEqual([row.ttftMs, row.inputTokens, row.outputTokens, row.retryCount, row.timeoutMs, row.latencyMs], [13, 0, 0, 65_535, 4_294_967_295, 2_147_483_647]);
});

test("a group whose server stopped is continued where it was, without a second row or a second count", async () => {
  const span = makeSpan({ spanId: "cut-off", sessionId: "sess" });
  for (const hangAt of ["agentRuns", "sessions"]) {
    g.__hangAt = hangAt;
    void persistSpans([span]);
    while (written().at(-1)?.[0] !== hangAt) await new Promise((resolve) => setTimeout(resolve, 1));
  }
  g.__hangAt = "";
  await persistSpans([span]);
  assert.deepEqual(written().map(([write]) => write), ["rows", "agentRuns", "agentRuns", "sessions", "sessions"]);
});

test("spans of one project that arrive during a write share the next one, and each caller hears about its own span", async () => {
  const spans = Array.from({ length: 120 }, (_, index) => makeSpan({ spanId: `burst-${index}` }));
  const results = await Promise.allSettled([...spans, makeSpan({ spanId: "refused" }), makeSpan({ spanId: "elsewhere", projectDocId: "doc2" })].map(persistArrivingSpan));
  assert.deepEqual(results.flatMap((result, index) => result.status === "rejected" ? [index] : []), [120]);
  const runWrites = g.__calls.filter((call) => String(call[1]).startsWith("agentRuns."));
  assert.deepEqual(runWrites.map((call) => (call[2] as { steps?: unknown[] }).steps?.length ?? 1).sort((a, b) => a - b), [1, 1, 19, 50, 50]);
});

test("a span its group's run write cannot take does not fail the spans that came with it", async () => {
  g.__poison = "poison";
  g.__noRedis = true; // Each row is still saved once when nothing can be remembered.
  const results = await Promise.allSettled(["first", "ok-1", "poison", "ok-2"].map((spanId) => persistArrivingSpan(makeSpan({ spanId }))));
  g.__poison = "";
  g.__noRedis = false;
  assert.deepEqual(results.map((result) => result.status), ["fulfilled", "fulfilled", "rejected", "fulfilled"]);
  const rows = g.__calls.filter((call) => call[0] === "ingest").flatMap((call) => call[1] as { spanId: string }[]).map((row) => row.spanId);
  assert.deepEqual(rows.sort(), ["first", "ok-1", "ok-2", "poison"]);
});

test("spans beyond what may wait for one project are refused at once, by number and by size", async () => {
  const many = await Promise.allSettled(Array.from({ length: 803 }, (_, index) => persistArrivingSpan(makeSpan({ spanId: `queue-${index}` }))));
  assert.deepEqual(many.flatMap((result, index) => result.status === "rejected" ? [index] : []), [801, 802]);
  await new Promise((resolve) => setImmediate(resolve));
  const input = "x".repeat(15 * 1024 * 1024);
  const large = await Promise.allSettled(Array.from({ length: 4 }, (_, index) => persistArrivingSpan(makeSpan({ spanId: `large-${index}`, input }))));
  assert.deepEqual(large.map((result) => result.status), ["fulfilled", "fulfilled", "fulfilled", "rejected"]);
});

test("a write that hangs holds back the next one of its project for three seconds at most", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  g.__hangAt = "agentRuns.";
  void persistArrivingSpan(makeSpan({ spanId: "stuck" }));
  const later = persistArrivingSpan(makeSpan({ spanId: "later" }));
  await new Promise((resolve) => setImmediate(resolve));
  g.__hangAt = "";
  t.mock.timers.tick(3_000);
  await later;
  // A lone span goes out at once again.
  await persistArrivingSpan(makeSpan({ spanId: "after" }));
});
