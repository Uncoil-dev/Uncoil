import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { register } from "node:module";
import test, { beforeEach } from "node:test";
import { erasureProofText, type ErasureRecord } from "../../../../../../lib/erasure-proof.ts";

// The route runs unchanged; only the session, Convex and trace storage are stubbed.
const stubs: Record<string, string> = {
  "next/server": `export class NextRequest {} export const NextResponse = { json: (body, init) => ({ body, status: init?.status ?? 200 }) };`,
  "convex/_generated/api": `export const api = { projectData: { exportProject: "exportProject", eraseRuns: "eraseRuns", recordErasure: "recordErasure" } };`,
  "@/lib/auth-server": `export const isAuthenticated = async () => true;`,
  "@/lib/convex-server": `export const getAuthedConvexClient = async () => ({
    query: async () => { if (globalThis.__erase.denied) throw new Error("denied"); return {}; },
    mutation: async (fn, args) => { globalThis.__erase.log.push([fn, args]); return { hasMore: false }; },
  });`,
  "@/lib/tinybird": `
    export const findSubjectRuns = async () => globalThis.__erase.found;
    export const deleteRunAnalytics = async (_p, ids) => { if (globalThis.__erase.storageDown) throw new Error("down"); globalThis.__erase.log.push(["storage", ids]); };`,
};
const hooks = `
  const stubs = ${JSON.stringify(stubs)};
  export async function resolve(specifier, context, next) {
    if (specifier === "@/lib/erasure-proof") return next(${JSON.stringify(new URL("../../../../../../lib/erasure-proof.ts", import.meta.url).href)}, context);
    if (specifier in stubs) return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));
process.env.UNCOIL_API_KEY_HASH_SECRET = "test-" + "secret";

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

test("clears the dashboard in batches, then trace storage, then writes one audit entry that leaves the id out", async () => {
  const res = await post(ok);
  assert.equal(res.status, 200);
  assert.equal(res.body.runs, 150);
  const order = g.__erase.log.map(([where]) => where);
  assert.deepEqual(order, [...Array(15).fill("eraseRuns"), "storage", "recordErasure"]);
  const batches = g.__erase.log.filter(([where]) => where === "eraseRuns").map(([, args]) => (args as { runIds: string[] }).runIds);
  assert.deepEqual(batches.flat(), g.__erase.found.runIds);
  const audit = g.__erase.log.at(-1)?.[1] as Record<string, unknown>;
  assert.deepEqual({ ...audit, subjectHash: undefined, proof: undefined }, { projectId: "p1", kind: "endUser", runs: 150, steps: 400, subjectHash: undefined, proof: undefined });
  assert.equal(audit.proof, createHmac("sha256", "test-" + "secret").update(erasureProofText(audit as ErasureRecord)).digest("hex"));
  assert.match(String(audit.subjectHash), /^[0-9a-f]{16}$/);
  assert.doesNotMatch(JSON.stringify(audit), /user-7/);
});

test("a failure in trace storage writes no audit entry and asks for a repeat", async () => {
  g.__erase.storageDown = true;
  const res = await post(ok);
  assert.equal(res.status, 503);
  assert.match(String(res.body.error), /Run it again/);
  assert.ok(!g.__erase.log.some(([where]) => where === "recordErasure"));
});
