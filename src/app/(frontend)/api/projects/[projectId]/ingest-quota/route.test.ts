import { afterEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const query = vi.fn();
const peekRateLimit = vi.fn(async (_key: string, limit: number) => ({ used: 0, limit, remaining: limit, resetSeconds: 0 }));

vi.mock("@/lib/auth-server", () => ({ isAuthenticated: async () => true }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query }) }));
vi.mock("@/lib/redis-cache", () => ({ peekRateLimit: (key: string, limit: number) => peekRateLimit(key, limit) }));

const readDayUsage = vi.fn();
const readMonthUsage = vi.fn();
vi.mock("@/lib/plan-limits-server", () => ({ readDayUsage: (project: unknown) => readDayUsage(project), readMonthUsage: (project: unknown) => readMonthUsage(project) }));

import { GET } from "./route";

const get = () => GET({} as NextRequest, { params: Promise.resolve({ projectId: "p1" }) });

describe("GET /api/projects/[projectId]/ingest-quota", () => {
  afterEach(() => vi.clearAllMocks());

  it("shows the Free per-minute limit the ingest route enforces, not the paid one", async () => {
    query.mockResolvedValueOnce({ _id: "p1", planTier: "free" });
    expect((await (await get()).json()).limit).toBe(300);
  });

  it("adds today's count for the project's account", async () => {
    const day = { used: 9_600, limit: 10_000, refused: true };
    query.mockResolvedValueOnce({ _id: "p1", planTier: "free", ownerId: "o1" });
    readDayUsage.mockResolvedValueOnce(day);
    expect((await (await get()).json()).day).toEqual(day);
    expect(readDayUsage).toHaveBeenCalledWith(expect.objectContaining({ ownerId: "o1" }));
  });

  it("shows the full limit on paid plans", async () => {
    query.mockResolvedValueOnce({ _id: "p1", planTier: "pro" });
    expect((await (await get()).json()).limit).toBe(6_000);
  });
});
