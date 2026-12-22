import { describe, expect, it, vi } from "vitest";
import { firstFailure, readFirstFailure } from "./first-failure";

const at = (second: number) => `2026-12-22 03:00:0${second}.000`;
const root = { spanId: "root", spanType: "agent", traceName: "refund-agent", createdAt: at(0), errorType: "ApiError", errorMessage: "order_id is required" };
const search = { spanId: "s1", parentSpanId: "root", spanType: "tool", toolName: "search_orders", input: '{"q":1}', createdAt: at(1) };
const refund = { spanId: "s2", parentSpanId: "root", spanType: "tool", toolName: "issue_refund", createdAt: at(2), errorType: "ApiError", errorMessage: '422 Unprocessable Entity: {"error":"order_id is required"}' };

describe("firstFailure", () => {
  it("names the step that broke, not the agent around it, with a readable message", () => {
    expect(firstFailure([root, search, refund])).toEqual({ stepId: "s2", step: "issue_refund", errorType: "ApiError", message: "order_id is required" });
  });

  it("skips a failure that an identical later call recovered from", () => {
    const failedSearch = { ...search, errorType: "ValueError", errorMessage: "bad date" };
    expect(firstFailure([root, failedSearch, { ...search, spanId: "s1b", createdAt: at(2) }, { ...refund, createdAt: at(3) }])?.stepId).toBe("s2");
  });

  it("explains a failed step that has no message", () => {
    expect(firstFailure([{ ...refund, errorMessage: "", metadata: '{"errorCode":422}' }])).toMatchObject({ errorType: "ApiError 422", message: "This step failed without an error message." });
    expect(firstFailure([{ ...refund, errorType: "TimeoutError", errorMessage: "" }])?.message).toBe("This step timed out.");
    expect(firstFailure([search])).toBeNull();
  });
});

describe("readFirstFailure", () => {
  const answer = (spans: unknown[]) => new Response(JSON.stringify({ spans }));
  const noWait = () => Promise.resolve();

  it("asks again until the failed step can be read", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(new Response("", { status: 503 })).mockResolvedValueOnce(answer([search])).mockResolvedValueOnce(answer([search, refund]));
    expect((await readFirstFailure("p1", "run/1", () => true, fetcher, noWait))?.step).toBe("issue_refund");
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(fetcher.mock.calls[0][0]).toBe("/api/projects/p1/runs/run%2F1/spans?refresh=manual");
  });

  it("gives up after a few reads, and stops at once when the page moves on", async () => {
    const empty = vi.fn<typeof fetch>().mockImplementation(async () => answer([]));
    expect(await readFirstFailure("p1", "r", () => true, empty, noWait)).toBeNull();
    expect(empty).toHaveBeenCalledTimes(5);
    const unused = vi.fn<typeof fetch>();
    expect(await readFirstFailure("p1", "r", () => false, unused, noWait)).toBeNull();
    expect(unused).not.toHaveBeenCalled();
  });
});
