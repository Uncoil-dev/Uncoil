import { NextRequest } from "next/server";
import { beforeEach, expect, test, vi } from "vitest";

const query = vi.fn();
const action = vi.fn();

vi.mock("convex/_generated/api", () => ({ api: { agentRuns: { getByRunIdForViewer: "run" }, runWebhook: { getSettings: "settings", send: "send" } } }));
vi.mock("@/lib/auth-server", () => ({ isAuthenticated: vi.fn(async () => true) }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query, action }) }));
vi.mock("@/lib/redis-cache", () => ({ consumeRateLimit: vi.fn(async () => ({ allowed: true })) }));
vi.mock("@/lib/tinybird", () => ({ getSpansForRun: vi.fn(async () => [{ spanId: "s1", runId: "r1", projectId: "p1", createdAt: 1 }]) }));

const { POST } = await import("./route");
const { isAuthenticated } = await import("@/lib/auth-server");
const { consumeRateLimit } = await import("@/lib/redis-cache");

const send = () => POST(new NextRequest("https://uncoil.test/api/projects/p1/runs/r1/send-to-webhook", { method: "POST" }), { params: Promise.resolve({ projectId: "p1", runId: "r1" }) });

beforeEach(() => {
  vi.mocked(isAuthenticated).mockResolvedValue(true);
  vi.mocked(consumeRateLimit).mockResolvedValue({ allowed: true } as never);
  query.mockReset().mockImplementation(async (fn: unknown) => (fn === "settings" ? { configured: true, host: "hooks.example.com", signed: true } : { runId: "r1", status: "failed" }));
  action.mockReset().mockResolvedValue({ ok: true, status: 200 });
});

test("signed-out requests get 401 and send nothing", async () => {
  vi.mocked(isAuthenticated).mockResolvedValue(false);
  expect((await send()).status).toBe(401);
  expect(action).not.toHaveBeenCalled();
});

test("without a saved endpoint it asks for one and sends nothing", async () => {
  query.mockImplementation(async (fn: unknown) => (fn === "settings" ? { configured: false, host: null, signed: false } : { runId: "r1" }));
  expect((await send()).status).toBe(400);
  expect(action).not.toHaveBeenCalled();
});

test("sends the run's steps and answers with the host only, never the address", async () => {
  const response = await send();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true, host: "hooks.example.com" });
  expect(action).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ runId: "r1", spans: [expect.objectContaining({ spanId: "s1" })] }));
});

test("a refused delivery comes back as 502 with the reason", async () => {
  action.mockResolvedValue({ ok: false, status: 401, error: "The address refused the message (401)." });
  const response = await send();
  expect(response.status).toBe(502);
  expect((await response.json()).error).toMatch(/refused/);
});

test("rate limit answers 429 before reading anything", async () => {
  vi.mocked(consumeRateLimit).mockResolvedValue({ allowed: false } as never);
  expect((await send()).status).toBe(429);
  expect(query).not.toHaveBeenCalled();
});
