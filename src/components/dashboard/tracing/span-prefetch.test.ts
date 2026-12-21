import { afterEach, describe, expect, it, vi } from "vitest";
import { dashboardCache } from "@/lib/client-cache";
import { PREFETCH_TTL_MS, clearPrefetchedSpans, neighbourRunIds, prefetchSpans, rememberedSpans, rememberSpans, takeSpans } from "./span-prefetch";

const spans = (status = 200) => vi.fn(async () => new Response(JSON.stringify({ spans: [{ spanId: "s1" }] }), { status }));

describe("span prefetch", () => {
  afterEach(() => clearPrefetchedSpans());

  it("keeps a refreshed entry when the next hover exceeds the cache limit", async () => {
    const fetcher = spans();
    for (let i = 0; i < 20; i++) await prefetchSpans("p", String(i), fetcher, 0);
    await prefetchSpans("p", "0", fetcher, 16000);
    await prefetchSpans("p", "20", fetcher, 16001);
    await takeSpans("p", "0", fetcher, 16002);
    expect(fetcher).toHaveBeenCalledTimes(22);
  });

  it("opens a hovered trace with the request the hover already started", async () => {
    const fetcher = spans();
    prefetchSpans("p1", "run-1", fetcher, 1_000);
    const read = await takeSpans("p1", "run-1", fetcher, 1_200);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(read.body.spans).toEqual([{ spanId: "s1" }]);
  });

  it("asks again when the hover was too long ago or the trace was already opened", async () => {
    const fetcher = spans();
    prefetchSpans("p1", "run-1", fetcher, 1_000);
    await takeSpans("p1", "run-1", fetcher, 1_000 + PREFETCH_TTL_MS);
    await takeSpans("p1", "run-1", fetcher, 1_000 + PREFETCH_TTL_MS);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("does not keep a failed read", async () => {
    const fetcher = spans(503);
    await prefetchSpans("p1", "run-1", fetcher, 1_000);
    const read = await takeSpans("p1", "run-1", fetcher, 1_100);
    expect(read.status).toBe(503);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("does not keep an HTTP 200 read that says the steps are unavailable and empty", async () => {
    const unavailable = vi.fn(async () => new Response(JSON.stringify({ spans: [], unavailable: true }), { status: 200 }));
    await prefetchSpans("p1", "run-1", unavailable, 1_000);
    await takeSpans("p1", "run-1", unavailable, 1_100);
    expect(unavailable).toHaveBeenCalledTimes(2);
  });

  it("keeps an HTTP 200 read that is unavailable but still carries steps", async () => {
    const partial = vi.fn(async () => new Response(JSON.stringify({ spans: [{ spanId: "s1" }], unavailable: true }), { status: 200 }));
    await prefetchSpans("p1", "run-1", partial, 1_000);
    await takeSpans("p1", "run-1", partial, 1_100);
    expect(partial).toHaveBeenCalledTimes(1);
  });

  it("names the traces the arrow keys open next, and none when nothing in the list is open", () => {
    expect(neighbourRunIds(["a", "b", "c"], "b")).toEqual(["c", "a"]);
    expect(neighbourRunIds(["a", "b", "c"], "a")).toEqual(["b"]);
    expect(neighbourRunIds(["a", "b", "c"], "c")).toEqual(["b"]);
    expect(neighbourRunIds(["a", "b"], "gone")).toEqual([]);
    expect(neighbourRunIds(["a", "b"], null)).toEqual([]);
  });

  it("draws a reopened trace from the last load, only in the same project and only for a few minutes", () => {
    rememberSpans("p1", "run-1", [{ spanId: "s1" }], 1_000);
    expect(rememberedSpans("p1", "run-1", 2_000)).toEqual([{ spanId: "s1" }]);
    expect(rememberedSpans("p2", "run-1", 2_000)).toBeUndefined();
    expect(rememberedSpans("p1", "run-1", 1_000 + 5 * 60_000 + 1)).toBeUndefined();
    rememberSpans("p1", "run-2", [{ spanId: "s2" }], 1_000);
    clearPrefetchedSpans();
    expect(rememberedSpans("p1", "run-2", 1_000)).toBeUndefined();
  });

  it("does not show or reuse one account's steps after the signed-in identity changes", async () => {
    try {
      dashboardCache.setScope("user-a");
      rememberSpans("p1", "run-1", [{ spanId: "s1" }], 1_000);
      const fetcher = spans();
      prefetchSpans("p1", "run-1", fetcher, 1_000);
      expect(rememberedSpans("p1", "run-1", 1_100)).toEqual([{ spanId: "s1" }]);
      dashboardCache.setScope("user-b");
      expect(rememberedSpans("p1", "run-1", 1_100)).toBeUndefined();
      await takeSpans("p1", "run-1", fetcher, 1_200);
      expect(fetcher).toHaveBeenCalledTimes(2);
      dashboardCache.setScope("user-a");
      expect(rememberedSpans("p1", "run-1", 1_300)).toBeUndefined();
    } finally {
      dashboardCache.setScope(null);
    }
  });

  it("clears remembered steps on sign out", () => {
    try {
      dashboardCache.setScope("user-a");
      rememberSpans("p1", "run-1", [{ spanId: "s1" }], 1_000);
      dashboardCache.setScope(null);
      expect(rememberedSpans("p1", "run-1", 1_100)).toBeUndefined();
    } finally {
      dashboardCache.setScope(null);
    }
  });

  it("keeps only the six latest traces and drops any trace too large to hold", () => {
    for (let i = 0; i < 8; i++) rememberSpans("p1", `run-${i}`, [{ spanId: `s${i}` }], 1_000);
    expect(rememberedSpans("p1", "run-0", 1_000)).toBeUndefined();
    expect(rememberedSpans("p1", "run-1", 1_000)).toBeUndefined();
    expect(rememberedSpans("p1", "run-7", 1_000)).toEqual([{ spanId: "s7" }]);
    rememberSpans("p1", "huge", [{ spanId: "h", output: "x".repeat(8_000_001) }], 1_000);
    expect(rememberedSpans("p1", "huge", 1_000)).toBeUndefined();
    expect(rememberedSpans("p1", "run-7", 1_000)).toEqual([{ spanId: "s7" }]);
  });
});
