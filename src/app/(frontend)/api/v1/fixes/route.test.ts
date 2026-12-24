import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
const mutation = vi.fn();
const consumeRateLimit = vi.fn();

vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ query, mutation }) }));
const getSpansForRun = vi.fn();
vi.mock("@/lib/tinybird", () => ({ getSpansForRun: (...args: unknown[]) => getSpansForRun(...args) }));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: vi.fn() }));
vi.mock("@/lib/redis-cache", () => ({ consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args) }));

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";
const { GET, POST } = await import("./route");
const { hashApiKey } = await import("@/lib/api-keys");

const KEY = ["uncoil", "sk", "live", "abcdef0123456789"].join("_");
const headers = { authorization: `Bearer ${KEY}`, "content-type": "application/json" };

function post(body: unknown, h: Record<string, string> = headers) {
  return POST(new Request("http://localhost/api/v1/fixes", { method: "POST", headers: h, body: typeof body === "string" ? body : JSON.stringify(body) }));
}
function get(search = "?fingerprint=abc123", h: Record<string, string> = headers) {
  return GET(new Request(`http://localhost/api/v1/fixes${search}`, { headers: h }));
}

beforeEach(() => {
  query.mockReset();
  mutation.mockReset();
  consumeRateLimit.mockReset();
  getSpansForRun.mockReset();
  consumeRateLimit.mockResolvedValue({ allowed: true });
  // The project lookup answers only for a key hash; the fixes functions are told which key hash is calling.
  query.mockImplementation(async (_fn: unknown, args: { apiKeyHash?: string; fingerprint?: string }) => {
    if (args.fingerprint !== undefined) return [{ id: "f1", fingerprint: args.fingerprint, note: "retry on 429", createdAt: 0 }];
    return args.apiKeyHash ? { _id: "proj_A", name: "A", redactionEnabled: true, redactionRules: [] } : null;
  });
  mutation.mockImplementation(async (_fn: unknown, args: { fingerprint: string; note: string }) => ({ id: "f2", ...args, createdAt: 1000 }));
});

describe("/api/v1/fixes", () => {
  it("rejects a missing key without touching data", async () => {
    expect((await post({ fingerprint: "a", note: "b" }, {})).status).toBe(401);
    expect((await get("?fingerprint=a", {})).status).toBe(401);
    expect(mutation).not.toHaveBeenCalled();
  });

  it("saves a note as the calling key's project and redacts secrets in it", async () => {
    const response = await post({ fingerprint: "abc123", note: "mail ops@example.com about it", release: "v3" });
    expect(response.status).toBe(201);
    expect(mutation.mock.calls[0][1]).toMatchObject({ apiKeyHash: hashApiKey(KEY), fingerprint: "abc123", release: "v3" });
    expect(mutation.mock.calls[0][1].note).not.toContain("ops@example.com");
    const { fix } = await response.json();
    expect(fix).toMatchObject({ id: "f2", runId: null, release: "v3", createdAt: "1970-01-01T00:00:01.000Z" });
  });

  it("takes the fingerprint from a failed run when none is sent", async () => {
    const failing = [{ spanId: "s1", parentSpanId: "", spanType: "tool", toolName: "search_orders", modelId: "", errorType: "TimeoutError", errorMessage: "timed out after 30 s", createdAt: "2026-12-24 01:00:00.000" }];
    getSpansForRun.mockResolvedValue(failing);
    const { fingerprintOfFailure, summarizeFailure } = await import("@/lib/run-failure");
    const expected = fingerprintOfFailure(summarizeFailure(failing)!);
    expect((await post({ runId: "run_1", note: "raise the timeout" })).status).toBe(201);
    expect(getSpansForRun).toHaveBeenCalledWith("run_1", "proj_A");
    expect(mutation.mock.calls[0][1]).toMatchObject({ fingerprint: expected, runId: "run_1" });
  });

  it("refuses a run that did not fail", async () => {
    getSpansForRun.mockResolvedValue([{ spanId: "s1", parentSpanId: "", spanType: "agent", toolName: "a", modelId: "", errorType: "", errorMessage: "", createdAt: "2026-12-24 01:00:00.000" }]);
    expect((await post({ runId: "run_1", note: "x" })).status).toBe(404);
    expect(mutation).not.toHaveBeenCalled();
  });

  it("answers 429 when the project's stored notes are full", async () => {
    mutation.mockRejectedValueOnce(new Error("Fix note limit reached (2000 per project)."));
    const response = await post({ fingerprint: "abc123", note: "one more" });
    expect(response.status).toBe(429);
    expect((await response.json()).error).toContain("limit");
  });

  it("rejects bad bodies", async () => {
    for (const body of ["not json", {}, { fingerprint: "a" }, { fingerprint: "a", note: "x".repeat(501) }, { fingerprint: "a", note: "ok", runId: 5 }]) {
      expect((await post(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(mutation).not.toHaveBeenCalled();
  });

  it("lists notes for one fingerprint, scoped to the key", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(query.mock.calls.at(-1)?.[1]).toEqual({ apiKeyHash: hashApiKey(KEY), fingerprint: "abc123" });
    expect((await response.json()).fixes[0]).toMatchObject({ note: "retry on 429", runId: null });
    expect((await get("")).status).toBe(400);
  });

  it("answers 429 with Retry-After once a project is over its fix-note allowance", async () => {
    // The first count is the shared v1 limit, which still has room; the second is this route's own.
    consumeRateLimit.mockResolvedValueOnce({ allowed: true }).mockResolvedValueOnce({ allowed: false });
    const response = await post({ fingerprint: "a", note: "b" });
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("60");
    expect(mutation).not.toHaveBeenCalled();
    consumeRateLimit.mockResolvedValueOnce({ allowed: true }).mockResolvedValueOnce({ allowed: false });
    expect((await get()).status).toBe(429);
  });

  it("stops at the shared v1 limit before any fix-note work", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 17 });
    const response = await post({ fingerprint: "a", note: "b" });
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("17");
    expect(mutation).not.toHaveBeenCalled();
  });
});
