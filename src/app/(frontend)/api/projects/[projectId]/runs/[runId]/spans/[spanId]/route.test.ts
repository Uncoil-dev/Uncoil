import { NextRequest } from "next/server";
import { beforeEach, expect, test, vi } from "vitest";

const query = vi.fn();

vi.mock("@/lib/auth-server", () => ({ isAuthenticated: vi.fn(async () => true) }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query }) }));
vi.mock("@/lib/tinybird", () => ({ getSpansForRun: vi.fn() }));

const { GET } = await import("./route");
const { isAuthenticated } = await import("@/lib/auth-server");
const { getSpansForRun } = await import("@/lib/tinybird");

const request = (spanId = "s2") =>
  GET(new NextRequest(`https://uncoil.test/api/projects/p1/runs/r1/spans/${spanId}`), {
    params: Promise.resolve({ projectId: "p1", runId: "r1", spanId }),
  });

const span = (spanId: string) => ({ spanId, runId: "r1", projectId: "p1", createdAt: 1 });

beforeEach(() => {
  vi.mocked(isAuthenticated).mockResolvedValue(true);
  vi.mocked(getSpansForRun).mockReset().mockResolvedValue([span("s1"), span("s2")] as never);
  query.mockReset().mockResolvedValue({ status: "completed" });
});

test("returns only the requested span, with defaults filled in", async () => {
  const response = await request("s2");
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.span).toMatchObject({ spanId: "s2", inputTokens: 0, errorType: "", attachments: "[]" });
  expect(body.spans).toBeUndefined();
});

test("a secret in a stored error is hidden", async () => {
  vi.mocked(getSpansForRun).mockResolvedValue([{ ...span("s2"), errorType: "AuthError", errorMessage: "password=Tr0ub4dor-9x" }] as never);
  expect(await (await request()).text()).not.toContain("Tr0ub4dor-9x");
});

test("an unknown span id returns 404", async () => {
  expect((await request("missing")).status).toBe(404);
});

test("a run outside the project returns 404 without reading spans", async () => {
  query.mockResolvedValue(null);
  expect((await request()).status).toBe(404);
  expect(getSpansForRun).not.toHaveBeenCalled();
});

test("unauthenticated requests get 401 without reading spans", async () => {
  vi.mocked(isAuthenticated).mockResolvedValue(false);
  expect((await request()).status).toBe(401);
  expect(getSpansForRun).not.toHaveBeenCalled();
});

test("an analytics failure returns 503", async () => {
  vi.mocked(getSpansForRun).mockRejectedValue(new Error("down"));
  expect((await request()).status).toBe(503);
});
