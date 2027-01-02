import { describe, expect, it, vi } from "vitest";
import { endingFailure, passesOnError } from "@/lib/ending-failure";
import { firstFailure, readFirstFailure } from "./first-failure";

const at = (second: number) => `2026-12-22 03:00:0${second}.000`;
const root = { spanId: "root", spanType: "agent", traceName: "refund-agent", createdAt: at(0), errorType: "ApiError", errorMessage: '422 Unprocessable Entity: {"error":"order_id is required"}' };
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

  const lookup = { spanId: "s0", parentSpanId: "root", spanType: "tool", toolName: "lookup_customer", input: '{"id":9}', createdAt: at(1), errorType: "NotFound", errorMessage: "customer cus_9 not found" };

  it("names the step whose error ended the run, not an earlier one the agent caught", () => {
    expect(firstFailure([root, lookup, refund])?.step).toBe("issue_refund");
    // Tried again until the agent gave up: the last try ended it.
    expect(firstFailure([root, refund, { ...refund, spanId: "s3", createdAt: at(3) }])?.stepId).toBe("s3");
  });

  it("names the agent with its own error when its code crashed after a caught or retried error", () => {
    const crash = { ...root, errorType: "KeyError", errorMessage: "'total'" };
    const own = { stepId: "root", step: "refund-agent", errorType: "KeyError", message: "'total'" };
    expect(firstFailure([crash, lookup])).toEqual(own);
    expect(firstFailure([crash, lookup, { ...lookup, spanId: "s0b", createdAt: at(2), errorType: "", errorMessage: "" }])).toEqual(own);
  });

  it("follows a wrapped error, and one passed up through a nested agent, down to the step that raised it", () => {
    expect(firstFailure([{ ...root, errorType: "AgentError", errorMessage: `Refund failed: ${refund.errorMessage}` }, lookup, refund])?.step).toBe("issue_refund");
    const inner = { ...root, spanId: "inner", parentSpanId: "root", traceName: "refunds", createdAt: at(1) };
    expect(firstFailure([root, inner, { ...refund, parentSpanId: "inner" }])?.step).toBe("issue_refund");
  });

  it("tells an agent step that only passes on an error from one with an error of its own", () => {
    const steps = new Map([root, lookup, refund].map((step) => [step.spanId, step]));
    expect(passesOnError(root, refund, steps)).toBe(true);
    expect(passesOnError(root, lookup, steps)).toBe(false);
    expect(passesOnError(refund, root, steps)).toBe(false);
  });

  it("uses the first unrecovered failure when the agent's own step did not fail", () => {
    expect(firstFailure([{ ...root, errorType: "", errorMessage: "" }, lookup, refund])?.step).toBe("lookup_customer");
  });

  it("uses the first unrecovered failure when the agent failed without saying why", () => {
    for (const blank of [{ errorType: "otel_error", errorMessage: "error" }, { errorType: "", errorMessage: "" }]) {
      const spans = [{ ...root, spanType: "error", ...blank }, lookup, { ...lookup, spanId: "s0b", createdAt: at(2), errorType: "", errorMessage: "" }, { ...refund, createdAt: at(3) }];
      expect(endingFailure(spans)).toMatchObject({ step: { spanId: "s2" }, endedRun: false });
    }
    expect(endingFailure([{ ...root, errorMessage: "" }, lookup])).toMatchObject({ step: { spanId: "root" }, endedRun: true });
  });

  it("picks the last of the steps that hold the whole error, and not an earlier one that only says more", () => {
    const text = "connection timed out after 30 seconds";
    const cache = { ...search, errorType: "ApiError", errorMessage: `optional cache: ${text}, using fallback` };
    expect(endingFailure([{ ...root, errorMessage: text }, cache, { ...refund, errorMessage: text }])).toMatchObject({ step: { spanId: "s2" } });
  });

  const wrapped = { ...root, errorType: "AgentError", errorMessage: "booking could not be completed" };
  const cleanUp = { ...search, spanId: "s3", toolName: "release_table", createdAt: at(3) };

  it("follows the recorded cause past a clean-up step, through each agent that wrapped the error", () => {
    const inner = { ...wrapped, spanId: "inner", parentSpanId: "root", errorMessage: "research did not work out", createdAt: at(1), metadata: '{"causeStepId":"s2"}' };
    expect(firstFailure([{ ...wrapped, metadata: '{"causeStepId":"inner"}' }, inner, { ...refund, parentSpanId: "inner" }, cleanUp])?.stepId).toBe("s2");
    // The node passes its error on unchanged, and the cause is recorded on the node.
    const node = { ...wrapped, spanId: "node", parentSpanId: "root", createdAt: at(1), metadata: '{"causeStepId":"s2"}' };
    expect(firstFailure([wrapped, node, { ...refund, parentSpanId: "node" }, { ...cleanUp, parentSpanId: "node" }])?.stepId).toBe("s2");
    // A stop that a step noticed is not its fault, and a cause that is not stored says nothing.
    expect(firstFailure([{ ...wrapped, metadata: '{"causeStepId":"s2"}' }, { ...refund, errorType: "CancelledError" }, cleanUp])?.stepId).toBe("root");
    expect(firstFailure([{ ...wrapped, metadata: '{"causeStepId":"gone"}' }, refund, cleanUp])?.stepId).toBe("root");
  });

  it("names the failed tool when the agent reports a failure after one more model call, unless it went on with other tools", () => {
    const gaveUp = { ...root, errorType: "AgentFailed", errorMessage: "no usable source" };
    const reply = { spanId: "m1", parentSpanId: "root", spanType: "llm_call", createdAt: at(3) };
    expect(firstFailure([gaveUp, search, refund, reply])?.stepId).toBe("s2");
    expect(firstFailure([gaveUp, search, refund, { ...reply, createdAt: at(4) }, cleanUp])?.stepId).toBe("root");
    expect(firstFailure([gaveUp, search, refund, reply, { ...reply, spanId: "m2", createdAt: at(4) }])?.stepId).toBe("root");
    expect(firstFailure([wrapped, search, refund, reply])?.stepId).toBe("root");
  });

  it("names the agent when its own code crashed on a value, not the lookup that failed before it", () => {
    const crash = { ...root, errorType: "ValueError", errorMessage: "invalid literal for int() with base 10: 'n/a'" };
    expect(firstFailure([crash, refund])?.stepId).toBe("root");
    expect(firstFailure([{ ...crash, errorMessage: "no refund today" }, refund])?.stepId).toBe("s2");
  });

  it("does not blame a caught error when the next step started as soon as it failed", () => {
    expect(firstFailure([wrapped, { ...refund, latencyMs: 1000 }, cleanUp])?.stepId).toBe("root");
    expect(firstFailure([wrapped, { ...refund, latencyMs: 1000 }])?.stepId).toBe("s2");
  });

  it("names the step that used up a time limit around the run, and only when one step did", () => {
    const limit = { ...root, errorType: "TimeoutError", errorMessage: "", latencyMs: 5000 };
    const cut = { ...search, spanId: "slow", toolName: "slow_export", errorType: "CancelledError", errorMessage: "CancelledError", createdAt: at(1), latencyMs: 3990 };
    expect(firstFailure([limit, cut])?.stepId).toBe("slow");
    expect(firstFailure([limit, { ...cut, createdAt: at(4), latencyMs: 990 }])?.stepId).toBe("root");
    expect(firstFailure([limit, cut, { ...cut, spanId: "other" }])?.stepId).toBe("root");
    // Cancelled long before the limit: the agent went on without it.
    expect(firstFailure([{ ...limit, latencyMs: 7000 }, cut])?.stepId).toBe("root");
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

  const read = async (fetcher: typeof fetch, spanCount: number, isLive = () => true) => {
    const seen: (string | null)[] = [];
    await readFirstFailure({ projectId: "p1", runId: "run/1", spanCount, isLive, report: (failure) => seen.push(failure?.step ?? null), fetcher, wait: noWait });
    return seen;
  };

  it("asks again until every step can be read, and corrects itself when the rest arrive", async () => {
    const lookup = { ...search, spanId: "s0", toolName: "lookup_customer", errorType: "NotFound", errorMessage: "customer cus_9 not found" };
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(new Response("", { status: 503 })).mockResolvedValueOnce(answer([lookup])).mockResolvedValueOnce(answer([root, lookup, refund]));
    expect(await read(fetcher, 3)).toEqual(["lookup_customer", "issue_refund"]);
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(fetcher.mock.calls[0][0]).toBe("/api/projects/p1/runs/run%2F1/spans?refresh=manual");
  });

  it("gives up after a few reads, and stops at once when the page moves on", async () => {
    const empty = vi.fn<typeof fetch>().mockImplementation(async () => answer([]));
    expect(await read(empty, 1)).toEqual([null]);
    expect(empty).toHaveBeenCalledTimes(5);
    const unused = vi.fn<typeof fetch>();
    expect(await read(unused, 1, () => false)).toEqual([]);
    expect(unused).not.toHaveBeenCalled();
  });

  it("reports the steps of a good run until all of them can be read, and no failure", async () => {
    const good = { ...root, errorType: "", errorMessage: "" };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(answer([])).mockResolvedValueOnce(answer([search])).mockResolvedValueOnce(answer([good, search]));
    const steps: (number | null)[] = [], failures: unknown[] = [];
    const options = { projectId: "p1", runId: "r1", spanCount: 2, failed: false, isLive: () => true, report: (failure: unknown) => void failures.push(failure), reportSteps: (read: unknown[] | null) => void steps.push(read?.length ?? null), wait: noWait };
    await readFirstFailure({ ...options, fetcher });
    expect([steps, failures]).toEqual([[1, 2], []]);
    expect(fetcher).toHaveBeenCalledTimes(3);
    await readFirstFailure({ ...options, fetcher: async () => new Response("", { status: 503 }) });
    expect([steps, failures]).toEqual([[1, 2, null], []]);
  });
});
