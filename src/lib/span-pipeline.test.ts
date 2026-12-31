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
        await globalThis.__gate;
        if (globalThis.__badStep && (args.steps ?? [args]).some((step) => step.spanId === globalThis.__badStep)) throw new Error("[Request ID: 1] Server Error");
        if (globalThis.__hangAt && name.startsWith(globalThis.__hangAt)) await new Promise(() => {});
        const failSession = name.startsWith("sessions.") && globalThis.__failSession > 0;
        if (globalThis.__conflicts > 0 || failSession) {
          if (failSession) globalThis.__failSession--; else globalThis.__conflicts--;
          throw new Error('{"code":"OptimisticConcurrencyControlFailure","message":"Documents read from or written to the \\"agentRuns\\" table changed while this mutation was being run"}');
        }
        if (name === "agentRuns.upsertRunsFromSpans") return args.steps.map((_, index) => globalThis.__created && index === 0);
        return { created: globalThis.__created };
      },
    });`,
  "@/lib/redis-cache": `
    const values = new Map();
    export const getStrings = async (keys) => keys.map((key) => values.get(key) ?? null);
    export const setStrings = async (entries) => { for (const [key, value] of entries) values.set(key, value); };
    const held = globalThis.__held = new Map();
    export const pushHeld = async (project, items) => { if (!globalThis.__hold) return 0; const list = held.get(project) ?? []; list.push(...items); held.set(project, list); return list.length; };
    export const readHeld = async (project, count) => (held.get(project) ?? []).slice(0, count);
    export const removeHeld = async (project, items) => { const list = held.get(project) ?? []; for (const item of items) if (list.includes(item)) list.splice(list.indexOf(item), 1); };
    export const heldProjects = async () => [...held].filter(([, list]) => list.length).map(([project]) => project);`,
  "@/lib/crash-report": `export const reportHandledError = async () => {};`,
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
    if (specifier === "@/lib/span-pipeline") return next(${JSON.stringify(new URL("./span-pipeline.ts", import.meta.url).href)}, context);
    if (specifier === "@/lib/held-spans") return next(${JSON.stringify(new URL("./held-spans.ts", import.meta.url).href)}, context);
    if (specifier === "@/lib/ingest-payload") return next(${JSON.stringify(new URL("./ingest-payload.ts", import.meta.url).href)}, context);
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));

const g = globalThis as unknown as { __calls: unknown[][]; __created: boolean; __conflicts: number; __failSession: number; __failRow: boolean; __hangAt: string; __gate?: Promise<void>; __badStep?: string; __hold: boolean; __held: Map<string, string[]> };
const { persistSpan, persistSpans } = await import("./span-pipeline.ts");
const { MAX_TURN_MS, MAX_WAITING_SPANS, MAX_WAIT_MS, persistSpanInTurn } = await import("./span-groups.ts");
const { HOLD_MS, sweepHeld } = await import("./held-spans.ts");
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
  g.__gate = undefined;
  g.__badStep = undefined;
  g.__hold = false;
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

test("persistSpan leaves the session alone for a note about an open step, unless the note opened the run", async () => {
  const note = (spanId: string) => makeSpan({ spanId, spanType: "unfinished", sessionId: "sess" });
  g.__created = false;
  await persistSpan(note("a:unfinished"));
  assert.equal(g.__calls.some((c) => c[1] === "sessions.upsertFromSpan"), false);
  g.__created = true;
  await persistSpan(note("b:unfinished"));
  assert.equal(g.__calls.at(-1)?.[1], "sessions.upsertFromSpan");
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

test("persistSpan says when a failed step closes its run, so the failure inside it is not counted twice", async () => {
  await persistSpan(makeSpan({ spanType: "error", parentSpanId: "" }));
  await persistSpan(makeSpan({ spanType: "error", parentSpanId: "root" }));
  await persistSpan(makeSpan({ spanType: "run_end", parentSpanId: "" }));
  const closes = g.__calls.filter((c) => c[1] === "agentRuns.upsertRunFromSpan").map((c) => (c[2] as { closesRun?: boolean }).closesRun);
  assert.deepEqual(closes, [true, undefined, undefined]);
});

test("persistSpan tells the run when a step's cost is not known, and not for a free or listed one", async () => {
  await persistSpan(makeSpan({ costUsd: 0, metadata: { costSource: "none" } }));
  await persistSpan(makeSpan({ metadata: { costSource: "list" } }));
  await persistSpan(makeSpan({ metadata: {} }));
  await persistSpan(makeSpan({ costUsd: 0, spanType: "tool_call", modelId: "", inputTokens: 40, outputTokens: 2, metadata: { costSource: "none" } }));
  const unknown = g.__calls.filter((c) => c[1] === "agentRuns.upsertRunFromSpan").map((c) => (c[2] as { costUnknown?: boolean }).costUnknown);
  assert.deepEqual(unknown, [true, undefined, undefined, undefined]);
});

test("persistSpan tells the run when another try must follow a failed one", async () => {
  await persistSpan(makeSpan({ spanType: "llm_call", nextTryExpected: true }));
  await persistSpan(makeSpan({ spanType: "llm_call" }));
  const sent = g.__calls.filter((c) => c[1] === "agentRuns.upsertRunFromSpan").map((c) => (c[2] as { nextTryExpected?: boolean }).nextTryExpected);
  assert.deepEqual(sent, [true, undefined]);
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
  await persistSpans([makeSpan({ spanId: "g1", sessionId: "sess" }), makeSpan({ spanId: "g2" }), makeSpan({ spanId: "g3", sessionId: "sess" })], { onRowStored: (span) => stored.push(span.spanId) });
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
  await assert.rejects(persistSpans([first], { onRowStored: (span) => stored.push(span.spanId) }));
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
  await assert.rejects(persistSpans(group, { onRowStored: () => assert.fail("no row was saved") }));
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

const runWrites = () => g.__calls.filter((c) => c[0] === "mutation" && String(c[1]).startsWith("agentRuns.")).map((c) => (c[2] as { steps?: unknown[] }).steps?.length ?? 1);

test("persistSpans leaves the session alone for a note about an open step, unless the note opened the run", async () => {
  g.__created = false;
  await persistSpans([makeSpan({ spanId: "open:unfinished", spanType: "unfinished", sessionId: "sess" }), makeSpan({ spanId: "real", sessionId: "sess" })]);
  const sessions = g.__calls.filter((c) => c[1] === "sessions.upsertFromSpans").map((c) => (c[2] as { steps: { spanId: string }[] }).steps.map((step) => step.spanId));
  assert.deepEqual(sessions, [["real"]]);
});

test("spans of one project that arrive during a write go together in the next one, and another project does not wait", async () => {
  let open = () => {};
  g.__gate = new Promise((resolve) => { open = resolve; });
  const saves = Array.from({ length: 120 }, (_, i) => persistSpanInTurn(makeSpan({ spanId: `turn-${i}`, runId: `r${i % 7}` })));
  const other = persistSpanInTurn(makeSpan({ spanId: "other", projectDocId: "doc2" }));
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(runWrites(), [1, 1]);
  open();
  await Promise.all([...saves, other]);
  assert.deepEqual(runWrites(), [1, 1, 50, 50, 19]);
});

test("a span that cannot be saved fails alone, and the others sent at the same moment are saved once", async () => {
  g.__badStep = "bad";
  const ids = ["lone", "with-bad-1", "bad", "with-bad-2"];
  const results = await Promise.allSettled(ids.map((spanId) => persistSpanInTurn(makeSpan({ spanId }))));
  assert.deepEqual(results.map((result) => result.status), ["fulfilled", "fulfilled", "rejected", "fulfilled"]);
  const rows = g.__calls.filter((c) => c[0] === "ingest").flatMap((c) => c[1] as { spanId: string }[]).map((row) => row.spanId);
  assert.deepEqual(rows.sort(), [...ids].sort());
});

test("a write that hangs does not hold back the project's next spans for longer than a sender waits", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  g.__gate = new Promise(() => {});
  void persistSpanInTurn(makeSpan({ spanId: "hangs", projectDocId: "doc3" }));
  const next = persistSpanInTurn(makeSpan({ spanId: "next", projectDocId: "doc3" }));
  await new Promise((resolve) => setImmediate(resolve));
  g.__gate = undefined;
  t.mock.timers.tick(MAX_TURN_MS);
  await next;
});

test("a group that lost to an outage or a collision is given back whole, not written again one by one", async () => {
  g.__conflicts = 1_000;
  const results = await Promise.allSettled(["c0", "c1", "c2", "c3"].map((spanId) => persistSpanInTurn(makeSpan({ spanId, projectDocId: "doc4" }))));
  assert.ok(results.every((result) => result.status === "rejected"));
  assert.deepEqual(runWrites(), [1, 1, 1, 1, ...Array(10).fill(3)]);
});

test("the line of waiting spans has an end, and a span that waited too long is given back without being stored", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  g.__gate = new Promise(() => {});
  const send = (spanId: string) => persistSpanInTurn(makeSpan({ spanId, projectDocId: "doc5" })).then(() => "stored", (error: Error) => error.message);
  void send("hangs");
  const waiting = Array.from({ length: MAX_WAITING_SPANS }, (_, i) => send(`late-${i}`));
  assert.match(await send("one too many"), /Too many spans/);
  t.mock.timers.tick(MAX_WAIT_MS + 1);
  assert.ok((await Promise.all(waiting)).every((answer) => /waited too long/.test(answer)));
  assert.equal(g.__calls.filter((c) => c[0] === "ingest").length, 1);
});

const summaries = () => g.__calls.filter((c) => c[0] === "mutation").map(([, name, args]) => [name, ((args as { steps?: Span[] }).steps ?? [args as Span]).map((step) => step.spanId)]);

test("steps that follow each other within seconds are answered at once and added to their run in one write", async (t) => {
  g.__hold = true;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await persistSpanInTurn(makeSpan({ spanId: "h1", projectDocId: "held", input: "the text" }));
  await persistSpanInTurn(makeSpan({ spanId: "h2", projectDocId: "held" }));
  assert.deepEqual(summaries(), []);
  assert.equal(g.__held.get("held")!.join().includes("the text"), false);
  t.mock.timers.tick(HOLD_MS);
  t.mock.timers.reset();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(summaries(), [["agentRuns.upsertRunsFromSpans", ["h1", "h2"]]]);
  assert.equal(g.__calls.filter((c) => c[0] === "ingest").length, 2);
  assert.deepEqual(g.__held.get("held"), []);
});

test("a step that ends the run is added with the held ones before it is answered", async () => {
  g.__hold = true;
  await persistSpanInTurn(makeSpan({ spanId: "e1", projectDocId: "ends", sessionId: "sess", metadata: { costSource: "none", other: "x" }, costUsd: 0 }));
  await persistSpanInTurn(makeSpan({ spanId: "e2", projectDocId: "ends", sessionId: "sess", spanType: "error" }));
  assert.deepEqual(summaries(), [["agentRuns.upsertRunsFromSpans", ["e1", "e2"]], ["sessions.upsertFromSpans", ["e1", "e2"]]]);
  assert.equal((g.__calls.find((c) => c[0] === "mutation")![2] as { steps: Array<{ costUnknown?: boolean }> }).steps[0].costUnknown, true);
});

test("held steps survive a failed write, and the sweep adds what is left without saving a row or counting a run twice", async () => {
  g.__hold = true;
  g.__failSession = 10;
  await persistSpanInTurn(makeSpan({ spanId: "f1", projectDocId: "fails", sessionId: "sess", spanType: "run_end" }));
  assert.equal(g.__held.get("fails")!.length, 1);
  g.__calls = [];
  await sweepHeld();
  assert.deepEqual(summaries(), [["sessions.upsertFromSpans", ["f1"]]]);
  assert.equal(g.__calls.some((c) => c[0] === "ingest"), false);
  assert.deepEqual(g.__held.get("fails"), []);
});

test("one held step the database refuses does not keep the others from their run", async () => {
  g.__hold = true;
  g.__badStep = "b1";
  await persistSpanInTurn(makeSpan({ spanId: "b1", projectDocId: "bad" }));
  await persistSpanInTurn(makeSpan({ spanId: "b2", projectDocId: "bad", spanType: "run_end" }));
  assert.deepEqual(summaries().at(-1), ["agentRuns.upsertRunsFromSpans", ["b2"]]);
  assert.deepEqual(g.__held.get("bad"), []);
});
