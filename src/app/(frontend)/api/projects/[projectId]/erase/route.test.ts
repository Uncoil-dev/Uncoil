import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { register } from "node:module";
import test, { beforeEach } from "node:test";
import { erasureProofText, type ErasureRecord } from "../../../../../../lib/erasure-proof.ts";

// The route runs unchanged; only the session, Convex and trace storage are stubbed.
const stubs: Record<string, string> = {
  "next/server": `export class NextRequest {} export const NextResponse = { json: (body, init) => ({ body, status: init?.status ?? 200 }) };`,
  "convex/_generated/api": `export const api = { projectData: { exportProject: "exportProject", eraseRuns: "eraseRuns", eraseLeftovers: "eraseLeftovers", forgetInSessions: "forgetInSessions", personRecords: "personRecords", recordErasure: "recordErasure" } };`,
  "@/lib/auth-server": `export const isAuthenticated = async () => true;`,
  "@/lib/convex-server": `export const getAuthedConvexClient = async () => ({
    query: async (fn, args) => { if (globalThis.__erase.denied) throw new Error("denied"); return fn === "personRecords" ? { feedback: [], more: false, other: 0, ...globalThis.__erase.people[args.endUserId] } : {}; },
    mutation: async (fn, args) => { if (fn === globalThis.__erase.failing && !args.started) throw new Error("down"); globalThis.__erase.log.push([fn, args]); if (fn === globalThis.__erase.more) { globalThis.__erase.more = ""; return { hasMore: true }; } return { hasMore: false }; },
  });`,
  "@/lib/redis-cache": `export const deleteKeys = async (keys) => { globalThis.__erase.log.push(["cache", keys]); };`,
  "@/lib/tinybird": `
    export const findSubjectRuns = async () => globalThis.__erase.found;
    export const findSubjectErrorGroups = async () => ["g1"];
    export const deleteRunAnalytics = async (_p, ids) => { if (globalThis.__erase.storageDown) throw new Error("down"); globalThis.__erase.log.push(["storage", ids]); };`,
};
const hooks = `
  const stubs = ${JSON.stringify(stubs)};
  export async function resolve(specifier, context, next) {
    if (specifier === "@/lib/run-cache-keys") return next(${JSON.stringify(new URL("../../../../../../lib/run-cache-keys.ts", import.meta.url).href)}, context);
    if (specifier === "@/lib/erasure-proof") return next(${JSON.stringify(new URL("../../../../../../lib/erasure-proof.ts", import.meta.url).href)}, context);
    if (specifier in stubs) return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));
process.env.UNCOIL_API_KEY_HASH_SECRET = "test-" + "secret";

type Run = { runId: string; steps: number; subjects: string[]; recent?: boolean };
type State = { denied: boolean; storageDown: boolean; failing: string; more: string; people: Record<string, { feedback?: string[]; other?: number }>; found: { runs: Run[]; sessionIds: string[]; sharedSessions: { sessionId: string }[] }; log: [string, unknown][] };
const g = globalThis as unknown as { __erase: State };
const { POST } = await import("./route.ts");
type Res = { status: number; body: Record<string, unknown> };
const post = (body: unknown) => POST({ json: async () => body } as never, { params: Promise.resolve({ projectId: "p1" }) }) as unknown as Promise<Res>;
const ok = { kind: "endUser", values: ["user-7"], confirmValue: "user-7", confirmationWord: "DELETE" };
const list = { kind: "session", values: ["c1", "c2", "gone"], confirmationWord: "DELETE" };
const order = () => g.__erase.log.map(([where, args]) => (where === "eraseLeftovers" ? ((args as { endUserIds: string[] }).endUserIds.length ? "people" : "explanations") : where)).filter((where, i, all) => where !== all[i - 1]);
const logged = (name: string) => g.__erase.log.filter(([where]) => where === name).map(([, args]) => args as Record<string, unknown>);

beforeEach(() => {
  const runs = Array.from({ length: 150 }, (_, i) => ({ runId: `r${i}`, steps: 2, subjects: ["user-7"] }));
  g.__erase = { denied: false, storageDown: false, failing: "", more: "", people: {}, found: { runs, sessionIds: ["s1"], sharedSessions: [{ sessionId: "s2" }] }, log: [] };
});

test("refuses a mismatched id, an unusable list or a non-admin before deleting anything", async () => {
  for (const bad of [{ confirmValue: "user-8" }, { confirmationWord: "delete" }, { kind: "project" }, { values: [] }, { values: ["user-7", " "] }, { values: "user-7" }, { values: Array.from({ length: 101 }, (_, i) => `u${i}`) }]) {
    assert.equal((await post({ ...ok, ...bad })).status, 400, JSON.stringify(bad));
  }
  g.__erase.denied = true;
  assert.equal((await post(ok)).status, 403);
  assert.equal((await post({ ...ok, preview: true })).status, 403);
  assert.deepEqual(g.__erase.log, []);
});

test("notes the start, clears the dashboard, saved copies and trace storage, sweeps once more, then writes the audit entry without the id", async () => {
  const res = await post(ok);
  assert.equal(res.status, 200);
  assert.equal(res.body.runs, 150);
  // What finds a person without runs goes last, so a request that failed before that can still be repeated for them.
  assert.deepEqual(order(), ["recordErasure", "eraseRuns", "explanations", "cache", "storage", "eraseRuns", "forgetInSessions", "storage", "explanations", "cache", "people", "recordErasure"]);
  const batches = logged("eraseRuns");
  assert.equal(batches.length, 31);
  assert.deepEqual(batches[30], { projectId: "p1", runIds: [], sessionIds: ["s1"], emptySessionsOnly: true });
  assert.deepEqual(logged("forgetInSessions"), [{ projectId: "p1", sessionIds: ["s1", "s2"], endUserIds: ["user-7"] }]);
  assert.deepEqual(batches.slice(0, 15).flatMap((batch) => batch.runIds), g.__erase.found.runs.map((run) => run.runId));
  assert.deepEqual([batches[0].sessionIds, batches[0].sharedSessions, batches[1].sessionIds], [["s1"], [{ sessionId: "s2" }], []]);
  const saved = { projectId: "p1", endUserIds: [], errorGroups: ["g1"] };
  assert.deepEqual(logged("eraseLeftovers"), [saved, saved, { projectId: "p1", endUserIds: ["user-7"], errorGroups: [] }]);
  assert.deepEqual(logged("cache")[0], logged("cache")[1]);
  const keys = logged("cache")[0] as unknown as string[];
  assert.ok(keys.includes("analytics:spans:p1:r149") && keys.includes("analytics:stats:p1:30"));
  const [start, audit] = logged("recordErasure");
  assert.deepEqual([start.started, start.subjectHash], [true, audit.subjectHash]);
  assert.deepEqual({ ...audit, subjectHash: undefined, proof: undefined }, { projectId: "p1", kind: "endUser", runs: 150, steps: 300, subjectHash: undefined, proof: undefined });
  for (const entry of [start, audit]) assert.equal(entry.proof, createHmac("sha256", "test-" + "secret").update(erasureProofText(entry as ErasureRecord)).digest("hex"));
  assert.notEqual(start.proof, audit.proof);
  assert.match(String(audit.subjectHash), /^[0-9a-f]{16}$/);
  assert.doesNotMatch(JSON.stringify(audit), /user-7/);
});

test("a call that has more to delete is repeated with the same ids, for runs and for people", async () => {
  g.__erase.more = "eraseRuns";
  assert.equal((await post(ok)).status, 200);
  assert.deepEqual(logged("eraseRuns")[0], logged("eraseRuns")[1]);
  g.__erase = { ...g.__erase, log: [], more: "eraseLeftovers", people: { "user-7": { feedback: ["x"] } }, found: { runs: [], sessionIds: [], sharedSessions: [] } };
  assert.equal((await post(ok)).status, 200);
  assert.deepEqual(logged("eraseLeftovers").map((args) => args.endUserIds), [["user-7"], ["user-7"]]);
});

test("without the server secret nothing is deleted, since the audit entry could not be made", async () => {
  const secret = process.env.UNCOIL_API_KEY_HASH_SECRET;
  delete process.env.UNCOIL_API_KEY_HASH_SECRET;
  try {
    assert.equal((await post(ok)).status, 500);
    assert.deepEqual(g.__erase.log, []);
  } finally {
    process.env.UNCOIL_API_KEY_HASH_SECRET = secret;
  }
});

test("a list shows what each id has, and is only deleted with the number of runs it showed", async () => {
  g.__erase.found.runs = [{ runId: "r1", steps: 3, subjects: ["c1"] }, { runId: "r2", steps: 4, subjects: ["c1", "c2"], recent: true }];
  const preview = await post({ ...list, preview: true, confirmationWord: undefined });
  assert.deepEqual(preview.body, { runs: 2, steps: 7, sessions: 1, feedback: 0, other: 0, moreFeedback: false, recent: 1, people: [
    { value: "c1", runs: 2, steps: 7, feedback: 0, other: 0 }, { value: "c2", runs: 1, steps: 4, feedback: 0, other: 0 }, { value: "gone", runs: 0, steps: 0, feedback: 0, other: 0 },
  ] });
  assert.equal((await post(list)).status, 400);
  const changed = await post({ ...list, confirmRuns: 3 });
  assert.equal(changed.status, 409);
  assert.match(String(changed.body.error), /now have 2 runs, not 3\. This request deleted nothing/);
  assert.deepEqual(g.__erase.log, []);
  assert.equal((await post({ ...list, confirmRuns: 2 })).status, 200);
  // One entry per id that had something, none for the id that was not found. Session ids are never treated as people.
  assert.deepEqual(logged("recordErasure").filter((entry) => !entry.started).map((entry) => [entry.kind, entry.runs, entry.steps]), [["session", 2, 7], ["session", 1, 4]]);
  assert.ok(logged("eraseLeftovers").every((args) => !(args.endUserIds as string[]).length));
});

test("feedback someone left on another run is counted and deleted even when no run is theirs", async () => {
  g.__erase.found = { runs: [], sessionIds: [], sharedSessions: [] };
  assert.equal((await post(ok)).status, 404);
  g.__erase.people = { "user-7": { feedback: ["r1"] } };
  assert.equal((await post({ ...ok, preview: true })).body.feedback, 1);
  assert.equal((await post(ok)).status, 200);
  assert.deepEqual(logged("eraseLeftovers")[0].endUserIds, ["user-7"]);
  assert.deepEqual(logged("eraseRuns"), []);
  // Someone whose runs have expired can still have cost counters.
  g.__erase.people = { "user-7": { other: 2 } };
  assert.equal((await post(ok)).status, 200);
  // Feedback on a run that is deleted anyway is not counted twice.
  g.__erase.people = { "user-7": { feedback: ["r1", "r2"] } };
  g.__erase.found.runs = [{ runId: "r1", steps: 1, subjects: ["user-7"] }];
  assert.equal((await post({ ...ok, preview: true })).body.feedback, 1);
});

test("a failure in trace storage leaves only the start in the audit log, and what a repeat needs to find the person", async () => {
  g.__erase.storageDown = true;
  const res = await post(ok);
  assert.equal(res.status, 503);
  assert.match(String(res.body.error), /Run it again/);
  assert.deepEqual(logged("recordErasure").map((entry) => entry.started), [true]);
  assert.ok(!order().includes("people"));
});

test("a failed last step says the runs are gone and gives the reference, since a repeat may find nothing", async () => {
  g.__erase.failing = "recordErasure";
  const res = await post(ok);
  assert.equal(res.status, 500);
  assert.match(String(res.body.error), /The runs are deleted, but .* with reference [0-9a-f]{16}\./);
});

test("one run is deleted by its exact id, and what the dashboard keeps of it goes even when its steps are gone already", async () => {
  const one = { kind: "run", values: [" r1"], confirmValue: " r1", confirmationWord: "DELETE" };
  for (const bad of [{ values: [" r1", "r2"] }, { values: [""] }, { confirmValue: "r1" }, { confirmationWord: undefined }]) assert.equal((await post({ ...one, ...bad })).status, 400, JSON.stringify(bad));
  g.__erase.denied = true;
  assert.equal((await post(one)).status, 403);
  assert.deepEqual(g.__erase.log, []);
  g.__erase.denied = false;
  g.__erase.found = { runs: [{ runId: " r1", steps: 3, subjects: [" r1"] }], sessionIds: [], sharedSessions: [{ sessionId: "s2" }] };
  assert.equal((await post(one)).status, 200);
  assert.deepEqual(logged("storage"), [[" r1"], [" r1"]]);
  assert.deepEqual(logged("eraseRuns")[0], { projectId: "p1", runIds: [" r1"], sessionIds: [], sharedSessions: [{ sessionId: "s2" }] });
  assert.deepEqual(logged("recordErasure").map((entry) => [entry.kind, entry.runs, entry.steps, entry.started]), [["run", 1, 3, true], ["run", 1, 3, undefined]]);
  g.__erase = { ...g.__erase, log: [], found: { runs: [], sessionIds: [], sharedSessions: [] } };
  assert.equal((await post(one)).status, 200);
  assert.deepEqual(logged("eraseRuns")[0].runIds, [" r1"]);
});
