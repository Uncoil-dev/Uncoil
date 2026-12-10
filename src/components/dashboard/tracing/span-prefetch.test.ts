import { afterEach, describe, expect, it, vi } from "vitest";
import { PREFETCH_TTL_MS, clearPrefetchedSpans, prefetchSpans, takeSpans } from "./span-prefetch";

const spans = (status = 200) => vi.fn(async () => new Response(JSON.stringify({ spans: [{ spanId: "s1" }] }), { status }));

describe("span prefetch", () => {
  afterEach(() => clearPrefetchedSpans());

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
});
