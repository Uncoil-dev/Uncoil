import { NextRequest } from "next/server";
import { beforeEach, expect, test, vi } from "vitest";
import { buildKeptRun } from "@/lib/kept-run";
import type { SpanEvent } from "@/lib/span-pipeline";
import { analyzeLog } from "@/lib/tools/log-checker";

const state = { signedIn: true, admin: true, seen: new Set<string>(), broken: false, refuse: (() => false) as (span: SpanEvent) => boolean };
const persistSpans = vi.fn(async (spans: SpanEvent[]) => { if (state.broken) throw new Error("storage is down"); return new Map(spans.filter((span) => state.refuse(span)).map((span) => [span, "refused"])); });
const refund = vi.fn(async () => undefined);
vi.mock("@/lib/auth-server", () => ({ isAuthenticated: async () => state.signedIn }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query: async () => (state.admin ? { _id: "p1", planTier: "free", ownerId: null } : null) }) }));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: async () => undefined }));
vi.mock("@/lib/plan-limits-server", () => ({ planLimitResponse: async () => null, refundPlanUsage: refund }));
vi.mock("@/lib/redis-cache", () => ({
  consumeRateLimit: async () => ({ allowed: true }),
  claimOnce: async (key: string) => !state.seen.has(key) && Boolean(state.seen.add(key)),
  extendClaim: async () => true,
  releaseClaim: async (key: string) => { state.seen.delete(key); },
}));
vi.mock("@/lib/span-pipeline", () => ({ MAX_SPANS_PER_WRITE: 50, persistSpans }));

const { POST } = await import("./route");
const run = buildKeptRun(analyzeLog(JSON.stringify(Array.from({ length: 60 }, (_, i) => ({ name: `step ${i}`, type: "tool", output: "ok" })))));
const send = (body: unknown = run) => POST(new NextRequest("https://uncoil.test/api/projects/p1/kept-runs", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ projectId: "p1" }) });

beforeEach(() => {
  Object.assign(state, { signedIn: true, admin: true, seen: new Set(), broken: false, refuse: () => false });
  vi.clearAllMocks();
});

test("saves every step once, also when it is sent twice", async () => {
  expect(await (await send()).json()).toEqual({ ok: true, runId: run.id, notSaved: 0 });
  expect((await send()).status).toBe(200);
  expect(persistSpans.mock.calls.flatMap(([spans]) => spans)).toHaveLength(61);
});

test("saves nothing for someone signed out, without admin access or with another body", async () => {
  state.signedIn = false;
  expect((await send()).status).toBe(401);
  state.signedIn = true;
  state.admin = false;
  expect((await send()).status).toBe(403);
  state.admin = true;
  expect((await send({ ...run, steps: "all" })).status).toBe(422);
  expect(persistSpans).not.toHaveBeenCalled();
});

test("gives the steps back and can be tried again when storage is down", async () => {
  state.broken = true;
  expect((await send()).status).toBe(503);
  expect(refund).toHaveBeenCalledOnce();
  state.broken = false;
  expect((await send()).status).toBe(200);
  const times = persistSpans.mock.calls.map(([spans]) => spans[0].createdAt);
  expect(times[0]).toBe(times[1]);
});

test("says how many steps storage refused and gives those back", async () => {
  state.refuse = (span) => span.toolName === "step 3" || span.toolName === "step 55";
  expect(await (await send()).json()).toEqual({ ok: true, runId: run.id, notSaved: 2 });
  expect(refund).toHaveBeenCalledWith(expect.anything(), 2, expect.anything(), expect.anything());
});

test("does not say a run is saved when storage refused all of it", async () => {
  state.refuse = () => true;
  expect((await send()).status).toBe(503);
  expect(refund).toHaveBeenCalledOnce();
});
