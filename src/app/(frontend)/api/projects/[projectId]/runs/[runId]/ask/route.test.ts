import { beforeEach, expect, it, vi } from "vitest";

// The session, Convex, trace storage and the model's HTTP call are replaced. The route's own rules run as written.
const state = vi.hoisted(() => ({ plan: "pro", own: null as object | null, status: 200, sent: [] as string[] }));

vi.mock("@/lib/customer-fetch", () => ({ customerFetch: (...sent: Parameters<typeof fetch>) => fetch(...sent) }));
vi.mock("@/lib/auth-server", () => ({ isAuthenticated: async () => true }));
vi.mock("@/lib/redis-cache", () => ({ consumeRateLimit: async () => ({ allowed: true }) }));
vi.mock("convex/_generated/api", () => ({ api: { agentRuns: { getByRunIdForViewer: "run" }, projects: { getProjectById: "project" }, evaluators: { startAi: "start" }, freeAiBudget: { settle: "settle" } } }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query: async (name: string) => (name === "project" ? { planTier: state.plan } : { runId: "r1" }), mutation: async () => ({ ok: true, free: false, holdId: "h1" }) }) }));
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ mutation: async () => null }) }));
vi.mock("@/lib/tinybird", () => ({ getSpansForRun: async () => [{ spanId: "a", spanType: "tool", toolName: "send", errorType: "ApiError", errorMessage: "no order" }] }));
vi.mock("@/lib/project-llm", () => ({ getProjectLlm: async () => state.own }));
vi.stubGlobal("fetch", async (url: string) => {
  state.sent.push(url);
  if (state.status !== 200) return Response.json({ errors: [{ message: "You have used up your daily free allocation of 10,000 neurons" }] }, { status: state.status });
  return Response.json({ choices: [{ message: { content: "The order was missing [s1]." } }] });
});
const { POST } = await import("./route");
const ask = async (question: string) => {
  const response = await POST({ json: async () => ({ question }) } as never, { params: Promise.resolve({ projectId: "p1", runId: "r1" }) });
  return { status: response.status, body: await response.json() as { answer?: string; stepIds?: string[]; source?: string } };
};

beforeEach(() => {
  process.env.UNCOIL_ASK_AI_API_KEY = "sk-test-key-for-routing";
  Object.assign(state, { plan: "pro", own: { provider: "custom", model: "my-model", baseUrl: "https://own.example/v1", apiKey: "k" }, status: 200, sent: [] });
});

it("answers on the project's own model, with links to the steps", async () => {
  expect((await ask("Which order was it?")).body).toMatchObject({ stepIds: ["a"], source: "ai" });
  expect(state.sent).toEqual(["https://own.example/v1/chat/completions"]);
});

it("names the problem with the own key and does not switch to Uncoil's", async () => {
  state.status = 401;
  expect((await ask("Which order was it?")).body.answer).toMatch(/key/i);
  expect(state.sent).toHaveLength(1);
});

it("says when Uncoil's AI is used up for the day", async () => {
  Object.assign(state, { own: null, status: 429 });
  expect((await ask("Which order was it?")).body.answer).toMatch(/Uncoil.s AI has run out for today.*connect your own model key/);
});

it("keeps typed questions a Pro feature", async () => {
  state.plan = "free";
  expect((await ask("Which order was it?")).status).toBe(402);
  expect(state.sent).toHaveLength(0);
});
