import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
const project = { _id: "proj_A", name: "A", redactionEnabled: true, redactionRules: [] as string[], apiKeyScope: undefined as string | undefined };
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ query }) }));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: vi.fn() }));
vi.mock("@/lib/redis-cache", () => ({ consumeRateLimit: vi.fn(async () => ({ allowed: true })) }));

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";
const { GET } = await import("./route");
const { hashApiKey } = await import("@/lib/api-keys");

const key = (end: string) => ["uncoil", "sk", "live", end].join("_");
const get = (search: string, apiKey?: string) => GET(new Request(`http://localhost/api/v1/datasets${search}`, { headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {} }));
let found: unknown;

beforeEach(() => {
  found = { name: "Refunds", version: 3, rows: [{ id: "i1", input: "refund ord_1 for ana@example.com", traceId: "run_1" }, { id: "i2", input: "hi", expectedOutput: "Hello" }], nextCursor: "next" };
  query.mockReset();
  query.mockImplementation(async (_fn: unknown, args: { name?: string; apiKeyHash: string }) => (args.name === undefined ? { ...project, apiKeyScope: args.apiKeyHash === hashApiKey(key("sendonly00000000")) ? "ingest" : undefined } : found));
});

describe("GET /api/v1/datasets", () => {
  it("returns one page of rows with hidden personal data", async () => {
    const response = await get("?name=Refunds&cursor=abc", key("abcdef0123456789"));
    expect(response.status).toBe(200);
    expect(query.mock.calls.at(-1)?.[1]).toEqual({ apiKeyHash: hashApiKey(key("abcdef0123456789")), name: "Refunds", cursor: "abc" });
    const body = await response.json();
    expect(body).toMatchObject({ dataset: { name: "Refunds", version: 3 }, items: [{ id: "i1", runId: "run_1", expectedOutput: null }, { id: "i2", input: "hi", expectedOutput: "Hello", runId: null }], next_cursor: "next" });
    expect(body.items[0].input).toContain("refund ord_1");
    expect(body.items[0].input).not.toContain("ana@example.com");
  });

  it("answers 404 when the key cannot open such a set", async () => {
    found = null;
    expect((await get("?name=Secret", key("abcdef0123456789"))).status).toBe(404);
  });

  it("refuses a missing name, a missing key and a send-only key before reading a set", async () => {
    expect((await get("", key("abcdef0123456789"))).status).toBe(400);
    expect((await get("?name=Refunds")).status).toBe(401);
    expect((await get("?name=Refunds", key("sendonly00000000"))).status).toBe(403);
    expect(query.mock.calls.every(([, args]) => args.name === undefined)).toBe(true);
  });
});
