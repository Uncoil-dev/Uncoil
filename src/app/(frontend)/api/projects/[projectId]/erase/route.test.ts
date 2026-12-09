import assert from "node:assert/strict";
import { register } from "node:module";
import test, { beforeEach } from "node:test";

// The route runs unchanged; only the session, Convex and trace storage are stubbed.
const stubs: Record<string, string> = {
  "next/server": `export class NextRequest {} export const NextResponse = { json: (body, init) => ({ body, status: init?.status ?? 200 }) };`,
  "convex/_generated/api": `export const api = { projectData: { exportProject: "exportProject", eraseRuns: "eraseRuns" } };`,
  "@/lib/auth-server": `export const isAuthenticated = async () => true;`,
  "@/lib/convex-server": `export const getAuthedConvexClient = async () => ({
    query: async () => { if (globalThis.__erase.denied) throw new Error("denied"); return {}; },
    mutation: async (_fn, args) => { globalThis.__erase.log.push(["convex", args]); },
  });`,
  "@/lib/tinybird": `
    export const findSubjectRuns = async () => globalThis.__erase.found;
    export const deleteRunAnalytics = async (_p, ids) => { if (globalThis.__erase.storageDown) throw new Error("down"); globalThis.__erase.log.push(["storage", ids]); };`,
};
const hooks = `
  const stubs = ${JSON.stringify(stubs)};
  export async function resolve(specifier, context, next) {
    if (specifier in stubs) return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));

type State = { denied: boolean; storageDown: boolean; found: { runIds: string[]; sessionIds: string[]; steps: number }; log: [string, unknown][] };
const g = globalThis as unknown as { __erase: State };
const { POST } = await import("./route.ts");
type Res = { status: number; body: Record<string, unknown> };
const post = (body: unknown) => POST({ json: async () => body } as never, { params: Promise.resolve({ projectId: "p1" }) }) as unknown as Promise<Res>;
const ok = { kind: "endUser", value: "user-7", confirmValue: "user-7", confirmationWord: "DELETE" };

beforeEach(() => {
  const runIds = Array.from({ length: 150 }, (_, i) => `r${i}`);
  g.__erase = { denied: false, storageDown: false, found: { runIds, sessionIds: ["s1"], steps: 400 }, log: [] };
});

test("refuses a mismatched id or a non-admin before deleting anything", async () => {
  assert.equal((await post({ ...ok, confirmValue: "user-8" })).status, 400);
  assert.equal((await post({ ...ok, kind: "project" })).status, 400);
  g.__erase.denied = true;
  assert.equal((await post(ok)).status, 403);
  assert.deepEqual(g.__erase.log, []);
});

test("clears trace storage first, then the dashboard in batches, with one audit entry that leaves the id out", async () => {
  const res = await post(ok);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.runs, 150);
  assert.deepEqual(g.__erase.log.map(([where]) => where), ["storage", "convex", "convex"]);
  const [first, last] = g.__erase.log.slice(1).map(([, args]) => args as { runIds: string[]; audit?: Record<string, unknown> });
  assert.equal(first.runIds.length, 100);
  assert.equal(first.audit, undefined);
  assert.equal(last.runIds.length, 50);
  assert.deepEqual({ ...last.audit, subjectHash: undefined }, { kind: "endUser", runs: 150, steps: 400, subjectHash: undefined });
  assert.doesNotMatch(JSON.stringify(last.audit), /user-7/);
});

test("leaves the dashboard alone when trace storage cannot be cleared", async () => {
  g.__erase.storageDown = true;
  assert.equal((await post(ok)).status, 503);
  assert.deepEqual(g.__erase.log, []);
});
