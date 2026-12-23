import { NextRequest } from "next/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

const query = vi.fn();
const mutation = vi.fn();

vi.mock("@/lib/auth-server", () => ({ isAuthenticated: vi.fn(async () => true) }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query, mutation }) }));
vi.mock("@/lib/redis-cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/redis-cache")>()),
  getJsonCache: vi.fn(async () => null),
  setJsonCache: vi.fn(async () => undefined),
}));
vi.mock("@/lib/tinybird", () => ({
  analyticsBackend: () => "clickhouse",
  getSpansForRun: vi.fn(),
}));

const { GET } = await import("./route");
const { accessKey, rememberAccess } = await import("@/lib/access-cache");
const { isAuthenticated } = await import("@/lib/auth-server");
const { getJsonCache, setJsonCache } = await import("@/lib/redis-cache");
const { getSpansForRun } = await import("@/lib/tinybird");

const request = (search = "") =>
  GET(new NextRequest(`https://uncoil.test/api/projects/p1/runs/r1/spans${search}`), {
    params: Promise.resolve({ projectId: "p1", runId: "r1" }),
  });

const span = (spanId: string, createdAt: number) => ({ spanId, runId: "r1", projectId: "p1", createdAt });

beforeEach(() => {
  vi.mocked(isAuthenticated).mockResolvedValue(true);
  vi.mocked(getSpansForRun).mockReset();
  query.mockReset().mockResolvedValue({ status: "completed" });
  // The cache mutation echoes the stored meta, as the Convex function does.
  mutation.mockReset().mockImplementation(async () => ({
    spans: [],
    meta: { source: "analytics", cacheStatus: "fresh", updatedAt: 1, ageMs: 0 },
  }));
});

test("unauthenticated requests get 401 without reading spans", async () => {
  vi.mocked(isAuthenticated).mockResolvedValue(false);
  const response = await request();
  expect(response.status).toBe(401);
  expect(getSpansForRun).not.toHaveBeenCalled();
});

test("a run outside the project returns 404 without reading spans", async () => {
  query.mockResolvedValue(null);
  const response = await request();
  expect(response.status).toBe(404);
  expect(getSpansForRun).not.toHaveBeenCalled();
});

test("spans are returned in the order the analytics reader gives them", async () => {
  vi.mocked(getSpansForRun).mockResolvedValue([span("a", 1), span("b", 2), span("c", 3)] as never);
  const response = await request();
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.spans.map((s: { spanId: string }) => s.spanId)).toEqual(["a", "b", "c"]);
  expect(body.spans[0]).toMatchObject({ inputTokens: 0, errorType: "", attachments: "[]" });
});

test("a run with no spans yet returns an empty list that is not marked unavailable", async () => {
  vi.mocked(getSpansForRun).mockResolvedValue([]);
  const response = await request();
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.spans).toEqual([]);
  expect(body.unavailable).toBeUndefined();
});

test("sort, direction and limit shape the returned spans", async () => {
  vi.mocked(getSpansForRun).mockResolvedValue([
    { ...span("a", 1), latencyMs: 50, costUsd: 0.3 },
    { ...span("b", 2), latencyMs: 900, costUsd: 0.1 },
    { ...span("c", 3), latencyMs: 200, costUsd: 0.2 },
  ] as never);
  const ids = async (search: string) =>
    ((await (await request(search)).json()).spans as { spanId: string }[]).map((s) => s.spanId);
  expect(await ids("?sort=durationMs&direction=desc")).toEqual(["b", "c", "a"]);
  expect(await ids("?sort=cost")).toEqual(["b", "c", "a"]);
  expect(await ids("?sort=startedAt&direction=desc&limit=2")).toEqual(["c", "b"]);
  expect(await ids("?limit=1")).toEqual(["a"]);
});

test.each(["?sort=name", "?sort=cost&direction=up", "?direction=asc", "?limit=0", "?limit=abc", "?limit=99999"])(
  "invalid query %s returns 400 without reading spans",
  async (search) => {
    const response = await request(search);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toEqual(expect.any(String));
    expect(getSpansForRun).not.toHaveBeenCalled();
  },
);

test("opening a trace right after this session loaded the project's list reads spans without another sign-in check", async () => {
  const signedIn = (cookie: string) => new NextRequest("https://uncoil.test/api/projects/p1/runs/r1/spans", { headers: { cookie: `__session_token=${cookie}` } });
  const open = (cookie: string) => GET(signedIn(cookie), { params: Promise.resolve({ projectId: "p1", runId: "r1" }) });
  vi.mocked(isAuthenticated).mockClear();
  vi.mocked(getSpansForRun).mockResolvedValue([span("a", 1)] as never);
  rememberAccess(accessKey(signedIn("listed"), "project", "p1"));

  const fast = await open("listed");
  expect(fast.status).toBe(200);
  expect((await fast.json()).spans.map((s: { spanId: string }) => s.spanId)).toEqual(["a"]);
  expect(isAuthenticated).not.toHaveBeenCalled();
  expect(query).not.toHaveBeenCalled();

  // Another session, with no recent project check of its own, still goes through the full check.
  vi.mocked(isAuthenticated).mockResolvedValue(false);
  expect((await open("other")).status).toBe(401);
});

test("cached steps are not served when the run check itself failed, and are when only analytics is down", async () => {
  const cached = { spans: [span("secret", 1)], meta: { updatedAt: Date.now() - 48 * 60 * 60_000 } };
  vi.mocked(getJsonCache).mockResolvedValue(cached);
  try {
    query.mockRejectedValue(new Error("access check failed"));
    expect((await (await request()).json()).spans).toEqual([]);

    query.mockReset().mockResolvedValueOnce({ status: "completed" }).mockResolvedValue(null);
    vi.mocked(getSpansForRun).mockRejectedValue(new Error("down"));
    expect((await (await request()).json()).spans).toHaveLength(1);
  } finally {
    vi.mocked(getJsonCache).mockResolvedValue(null);
  }
});

describe("errors stored with a readable secret", () => {
  const secret = "Tr0ub4dor-9x";
  const failed = { ...span("a", 1), input: "kept", output: `password=${secret}`, errorType: "AuthError", errorMessage: `login failed: password=${secret} for order 1182`, stackTrace: `File app.py\nlogin(password="${secret}")` };
  // Each test uses its own project, because a project's choice is remembered for a minute.
  const open = (projectId: string, search = "") => GET(new NextRequest(`https://uncoil.test/api/projects/${projectId}/runs/r1/spans${search}`), { params: Promise.resolve({ projectId, runId: "r1" }) });
  const project = (settings: object | Error) => query.mockImplementation(async (_ref, args) => {
    if ("runId" in args) return { status: "completed" };
    if (settings instanceof Error) throw settings;
    return settings;
  });
  beforeEach(() => { vi.mocked(getSpansForRun).mockResolvedValue([failed] as never); });

  test("are hidden in the answer, with the rest of the error readable and the stored copy unchanged", async () => {
    project({ redactionEnabled: true, redactionRules: [] });
    const body = await (await open("on")).json();
    expect(JSON.stringify(body)).not.toContain(secret);
    expect(body.spans[0]).toMatchObject({ errorType: "AuthError", input: "kept" });
    expect(body.spans[0].errorMessage).toMatch(/^login failed: .*order 1182$/);
    expect(vi.mocked(setJsonCache).mock.lastCall?.[1]).toMatchObject({ spans: [{ errorMessage: failed.errorMessage }] });
  });

  test("are hidden in cached answers and when the project cannot be read", async () => {
    project(new Error("down"));
    vi.mocked(getJsonCache).mockResolvedValueOnce({ spans: [failed], meta: { source: "analytics", cacheStatus: "fresh", updatedAt: Date.now(), ageMs: 0 } } as never);
    const text = await (await open("cached")).text();
    expect(text).toContain("cache_fresh");
    expect(text).not.toContain(secret);
  });

  test("are shown as sent when the project turned hiding off", async () => {
    project({ redactionEnabled: false, redactionRules: [] });
    expect((await (await open("off")).json()).spans[0].errorMessage).toBe(failed.errorMessage);
  });

  test("are hidden in the output of a failed step that has no error text", async () => {
    project({ redactionEnabled: true, redactionRules: [] });
    const bare = { ...failed, errorType: "", errorMessage: "", stackTrace: "" };
    vi.mocked(getSpansForRun).mockResolvedValue([{ ...bare, spanType: "error" }, { ...bare, spanId: "b", spanType: "tool", timedOut: true }] as never);
    expect(await (await open("bare")).text()).not.toContain(secret);
  });

  test("follow the project's own rules, and look the project up once", async () => {
    project({ redactionEnabled: true, redactionRules: ["email"] });
    vi.mocked(getSpansForRun).mockResolvedValue([{ ...failed, errorMessage: "ann@example.com sent 555-12-3456" }] as never);
    for (let n = 0; n < 2; n++) expect((await (await open("rules")).json()).spans[0].errorMessage).toBe("[REDACTED_EMAIL] sent 555-12-3456");
    expect(query.mock.calls.filter(([, args]) => !("runId" in args))).toHaveLength(1);
  });

  test("cost no project lookup when there is nothing to hide", async () => {
    vi.mocked(getSpansForRun).mockResolvedValue([{ ...failed, errorMessage: "order_id is required", stackTrace: "", output: "order_id is required" }] as never);
    await open("clean");
    expect(query).toHaveBeenCalledTimes(1);
  });
});
