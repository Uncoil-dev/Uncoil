import { beforeEach, expect, it, vi } from "vitest";

// Only the session, Convex, storage and the model call are replaced. The route and the evidence check run as written.
const state = vi.hoisted(() => ({ run: true, checksLeft: 50, modelCalls: 0, reply: "", seen: new Map<string, number>(), cache: new Map<string, unknown>(), redis: true, own: false, ownBroken: false, aiOff: false, spans: [] as object[] }));

vi.mock("@/lib/project-route-access", () => ({ denyProjectAccess: async () => null }));
vi.mock("convex/_generated/api", () => ({ api: { agentRuns: { getByRunIdForViewer: "run" }, evaluators: { startAi: "start" }, freeAiBudget: { settle: "settle" } } }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query: async () => (state.run ? { runId: "r" } : null), mutation: async () => (state.aiOff ? { ok: false, reason: "off" } : state.checksLeft-- > 0 ? { ok: true, free: false, holdId: null } : { ok: false, reason: "checks" }) }) }));
vi.mock("@/lib/tinybird", () => ({ getSpansForRun: async () => state.spans }));
vi.mock("@/lib/project-llm", () => ({ getProjectLlm: async () => { if (state.ownBroken) throw new Error("Your own AI connection can't be used."); return (state.own ? { provider: "openai", model: null, baseUrl: "https://example.test/v1", apiKey: "k" } : null); }, chatUrl: () => "" }));
vi.mock("@/lib/llm-chain", () => ({ chainCalls: () => [], completeWithFallback: async () => { state.modelCalls++; return { text: state.reply }; } }));
vi.mock("@/lib/redis-cache", () => ({
  consumeRateLimit: async (key: string, _: number, limit: number) => {
    if (!state.redis) throw new Error("REDIS_URL is not set");
    state.seen.set(key, (state.seen.get(key) ?? 0) + 1);
    return { allowed: state.seen.get(key)! <= limit };
  },
  getJsonCache: async (key: string) => state.cache.get(key) ?? null,
  setJsonCache: async (key: string, value: unknown) => { state.cache.set(key, value); },
}));

process.env.UNCOIL_ASK_AI_API_KEY = "sk-test-key-for-routing";
const { POST } = await import("./route");

const post = async (runId = "r1", body: object = { stepId: "refund" }) => {
  const response = await POST({ json: async () => body } as never, { params: Promise.resolve({ projectId: "p1", runId }) });
  return { status: response.status, body: await response.json() };
};
const steps = (message = "refund of $4200.00 is more than the $42.00 paid") => [
  { spanId: "lookup", spanType: "tool", toolName: "lookup_order", createdAt: "2026-12-21 10:00:01.000", input: "{}", output: '{"total":4200}' },
  { spanId: "refund", spanType: "tool", toolName: "issue_refund", createdAt: "2026-12-21 10:00:02.000", input: '{"amount_usd":4200}', errorType: "ValueError", errorMessage: message },
];

beforeEach(() => {
  process.env.UNCOIL_RUN_CAUSE_AUTO = "1";
  process.env.UNCOIL_RUN_CAUSE_PROJECTS = "p0, p1";
  Object.assign(state, { run: true, checksLeft: 50, modelCalls: 0, redis: true, own: false, ownBroken: false, aiOff: false, spans: steps(), reply: 'step: s1\nquote: "total":4200\ncause: The total is in cents.' });
  state.seen.clear();
  state.cache.clear();
});

it("names the earlier step on the first run that hits an error, and serves repeat views without another check", async () => {
  expect((await post()).body).toMatchObject({ stepId: "lookup", cause: "The total is in cents." });
  expect((await post()).body).toMatchObject({ stepId: "lookup" });
  expect([state.modelCalls, state.checksLeft]).toEqual([1, 49]);
});

it("does not reuse one run's cause for another run with the same error, and waits to be asked", async () => {
  await post("r1");
  state.spans = steps("refund of $900.00 is more than the $9.00 paid");
  expect((await post("r2")).body).toEqual({ ask: true });
  expect(state.modelCalls).toBe(1);
  expect((await post("r2", { stepId: "refund", ask: true })).body).toMatchObject({ stepId: "lookup" });
  expect(state.modelCalls).toBe(2);
});

it("makes no model call when the project has no AI checks left", async () => {
  state.checksLeft = 0;
  expect((await post()).status).toBe(429);
  expect(state.modelCalls).toBe(0);
});

it("only looks when asked while automatic lookups are off", async () => {
  delete process.env.UNCOIL_RUN_CAUSE_AUTO;
  expect((await post()).body).toEqual({ ask: true });
  expect([state.modelCalls, state.checksLeft]).toEqual([0, 50]);
  expect((await post("r1", { stepId: "refund", ask: true })).body).toMatchObject({ stepId: "lookup" });
  expect((await post()).body).toMatchObject({ stepId: "lookup" });
  expect(state.modelCalls).toBe(1);
});

it("spends nothing on opening a run when Redis is down or the project pays for its own key", async () => {
  state.redis = false;
  expect((await post()).body).toEqual({ ask: true });
  state.redis = true;
  state.own = true;
  expect((await post()).body).toEqual({ ask: true });
  expect([state.modelCalls, state.checksLeft]).toEqual([0, 50]);
});

it("sends nothing to Uncoil's model when the project's own connection can't be used", async () => {
  state.ownBroken = true;
  expect((await post()).body).toEqual({ ask: true });
  expect(await post("r1", { stepId: "refund", ask: true })).toEqual({ status: 409, body: { error: "Your own AI connection can't be used." } });
  expect([state.modelCalls, state.checksLeft]).toEqual([0, 50]);
});

it("sends nothing while Uncoil's AI is off, and only says so to someone who asks", async () => {
  state.aiOff = true;
  expect((await post()).body).toEqual({ ask: true });
  expect((await post("r1", { stepId: "refund", ask: true })).status).toBe(403);
  expect(state.modelCalls).toBe(0);
});

it("answers not enough evidence without a model call when the earlier steps recorded nothing", async () => {
  state.spans = steps().map((span) => ({ ...span, input: "", output: "" }));
  expect((await post()).body).toEqual({ stepId: null });
  expect(state.modelCalls).toBe(0);
});

it("refuses a run the viewer cannot read, and a step that did not fail", async () => {
  expect((await post("r1", { stepId: "lookup" })).status).toBe(422);
  state.run = false;
  expect((await post()).status).toBe(404);
  expect(state.modelCalls).toBe(0);
});

it.each([undefined, "", "p10"])("stays off for a project that is not switched on (%s)", async (value) => {
  if (value === undefined) delete process.env.UNCOIL_RUN_CAUSE_PROJECTS;
  else process.env.UNCOIL_RUN_CAUSE_PROJECTS = value;
  expect((await post("r1", { stepId: "refund", ask: true })).body).toEqual({ off: true });
  expect(state.modelCalls).toBe(0);
});

it("makes no model call for an error that already says the service refused or was down", async () => {
  state.spans = steps("401 invalid api key");
  expect((await post("r1", { stepId: "refund", ask: true })).body).toEqual({ off: true });
  expect([state.modelCalls, state.checksLeft]).toEqual([0, 50]);
});

it("does not save a broken model reply", async () => {
  state.reply = "I am not sure.";
  expect((await post()).status).toBe(502);
  expect(state.cache.size).toBe(0);
});
