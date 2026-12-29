// @vitest-environment node
import { afterEach, expect, test, vi } from "vitest";
import type { FixPromptSpan } from "@/lib/fix-prompt";
import { clearPrefetchedSpans } from "./span-prefetch";
import { findRuns, type FailedRun, type ReadRuns } from "./use-next-run";

vi.mock("convex/react", () => ({ useQuery: () => undefined }));

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();
const steps = (from: number, errorMessage = "") => [
  { spanId: "root", parentSpanId: "", spanType: "agent", toolName: "agent", input: "Refund order 7", createdAt: at(from) },
  { spanId: "s1", parentSpanId: "root", spanType: "tool", toolName: "issue_refund", input: "7", errorType: errorMessage && "Error", errorMessage, createdAt: at(from + 1) },
] as FixPromptSpan[];
const row = (runId: string, second: number, over: object = {}) => ({ runId, startedAt: at(second), spanCount: 2, errorCount: 0, environment: "", ...over });
const failed: FailedRun = { projectId: "p1", runId: "failed", traceName: "a, b", steps: steps(0, "no amount"), step: { step: "s1", name: "issue_refund" } };

/** Answers the list with `rows` and each run's steps from `runs`, and records what was asked. */
function serve(rows: object[], runs: Record<string, FixPromptSpan[]>) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    const run = /runs\/([^/]+)\/spans/.exec(url)?.[1];
    return Response.json(run ? { spans: runs[run] ?? [] } : { rows });
  });
  return asked;
}
const after = Date.parse(at(10));

afterEach(() => { vi.unstubAllGlobals(); clearPrefetchedSpans(); });

test("compares only runs that started after the cutoff", async () => {
  const asked = serve([row("new", 20), row("parallel", 12), row("early", 10), row("failed", 0)], { new: steps(20), parallel: steps(9) });
  const found = await findRuns(failed, after, new Map());
  expect(found.checks.map((check) => check.runId)).toEqual(["new"]);
  expect(found.all).toBe(true);
  expect(asked.some((url) => url.includes("/early/") || url.includes("/failed/"))).toBe(false);
  // A name with a comma is one name, not two.
  expect(new URL(asked[0], "http://x").searchParams.get("traceName")).toBe("a%2C%20b");
});

test("reads three runs at a time, and one again only when it has more steps", async () => {
  const rows = [24, 23, 22, 21].map((second) => row(`r${second}`, second));
  const runs = Object.fromEntries(rows.map(({ runId }, i) => [runId, steps(24 - i)]));
  const read: ReadRuns = new Map();
  serve(rows, runs);
  expect(await findRuns(failed, after, read)).toMatchObject({ all: false, checks: [{ runId: "r24" }, { runId: "r23" }, { runId: "r22" }] });
  expect(await findRuns(failed, after, read)).toMatchObject({ all: true, checks: { length: 4 } });
  const asked = serve([row("r24", 24, { spanCount: 3 }), ...rows.slice(1)], runs);
  await findRuns(failed, after, read);
  expect(asked.filter((url) => url.includes("/spans"))).toHaveLength(1);
});

test("does not claim to know every run while one is still going or the list is full", async () => {
  serve([row("busy", 30, { running: 1 }), row("done", 20)], { done: steps(20) });
  expect(await findRuns(failed, after, new Map())).toMatchObject({ all: false, running: true, checks: [{ runId: "done" }] });
  const many = Array.from({ length: 10 }, (_, i) => row(`m${i}`, 20 + i));
  serve(many, Object.fromEntries(many.map(({ runId }, i) => [runId, steps(20 + i)])));
  const read: ReadRuns = new Map();
  for (let i = 0; i < 4; i++) await findRuns(failed, after, read);
  expect(await findRuns(failed, after, read)).toMatchObject({ all: false, checks: { length: 10 } });
});
