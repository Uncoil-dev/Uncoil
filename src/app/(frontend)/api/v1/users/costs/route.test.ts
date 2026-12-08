import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();

vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ query }) }));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: vi.fn() }));

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";
const { GET } = await import("./route");

const KEY = ["uncoil", "sk", "live", "abcdef0123456789"].join("_");
const users = [
  { endUserId: 'acme, "inc"', costUsd: 1.5, runs: 3, failedRuns: 1 },
  { endUserId: null, costUsd: 0.25, runs: 1, failedRuns: 0 },
];

function get(search = "", headers: Record<string, string> = { authorization: `Bearer ${KEY}` }) {
  return GET(new Request(`http://localhost/api/v1/users/costs${search}`, { headers }));
}

beforeEach(() => {
  query.mockReset();
  query.mockImplementation(async (_fn: unknown, args: { apiKeyHash?: string; from?: string }) => {
    if (args.from) return { users, truncated: false };
    return args.apiKeyHash ? { _id: "proj_A", name: "A" } : null;
  });
});

describe("GET /api/v1/users/costs", () => {
  it("rejects a wrong key with 401 without reading costs", async () => {
    query.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
    expect((await get("", { authorization: "Bearer nope" })).status).toBe(401);
    expect(query.mock.calls.every(([, args]) => !("from" in args))).toBe(true);
  });

  it.each(["from=2026-13-01&to=2026-12-31", "from=2026-02-30&to=2026-03-01", "from=yesterday&to=2026-01-01", "from=2026-03-01&to=2026-02-01", "from=2026-01-01&to=2026-04-03", "format=xml"])(
    "returns 422 for %s", async (search) => {
      expect((await get(`?${search}`)).status).toBe(422);
    },
  );

  it("sums the whole of each day and defaults to last calendar month", async () => {
    const response = await get("?from=2026-01-01&to=2026-04-02");
    expect(await response.json()).toEqual({ from: "2026-01-01", to: "2026-04-02", truncated: false, users });
    expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ from: "2026-01-01T00:00:00.000Z", to: "2026-04-03T00:00:00.000Z" });

    vi.useFakeTimers({ now: new Date("2026-03-15T10:00:00Z"), toFake: ["Date"] });
    try {
      const body = await (await get()).json();
      expect(body).toMatchObject({ from: "2026-02-01", to: "2026-02-28" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns csv with a header row and escapes commas and quotes", async () => {
    const response = await get("?from=2026-01-01&to=2026-01-31&format=csv");
    expect(response.headers.get("content-type")).toContain("text/csv");
    expect(await response.text()).toBe('endUserId,costUsd,runs,failedRuns\n"acme, ""inc""",1.5,3,1\n,0.25,1,0\n');
  });
});
