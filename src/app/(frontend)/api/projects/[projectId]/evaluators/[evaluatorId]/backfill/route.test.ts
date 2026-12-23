import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getFunctionName } from "convex/server";

const query = vi.fn();
const backfillRuns = vi.fn();
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query }) }));
vi.mock("@/lib/project-llm", () => ({ getProjectLlm: async () => null }));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: vi.fn() }));
vi.mock("@/lib/tinybird", () => ({ backfillRuns: (...args: unknown[]) => backfillRuns(...args) }));

const reported = vi.fn();
vi.mock("@/lib/judge-run", () => ({ readJudgeRun: async (_projectId: string, runId: string) => ({ run: { conversation: "", steps: [{ tool: "refund", input: "", output: runId }] } }), tryReportWrongAnswer: (...args: unknown[]) => reported(...args) }));

const { POST } = await import("./route");
const call = (body: unknown) => POST(new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ projectId: "p1", evaluatorId: "e1" }) });
let canChange = true;
const run = (n: number) => ({ runId: `r${n}`, spanId: `s${n}`, spanType: "run_end", modelId: "", input: "", output: "" });

beforeEach(() => {
  vi.stubEnv("EVALUATION_INTERNAL_SECRET", "secret");
  vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://convex.test");
  query.mockReset();
  canChange = true;
  backfillRuns.mockReset();
  query.mockImplementation(async (ref: unknown) => {
    const name = getFunctionName(ref as never);
    if (name.includes("myAccess")) return { canChange, canAdmin: false, canPay: false };
    if (name.includes("latestVersion")) return 2;
    if (name.includes("gradedKeys")) return ["r1:s1:e1:2"];
    if (name.includes("summary")) return { aiOn: true, dailyLimit: 50, usedToday: 48, monthlyLimit: null, usedThisMonth: 0, topupChecksLeft: 0 };
    return { _id: "e1", type: "llm_judge", name: "Polite" };
  });
});

describe("POST backfill", () => {
  it("previews how many runs match and holds the batch to the Free checks left, without grading", async () => {
    backfillRuns.mockResolvedValue({ rows: [run(1), run(2), run(3), run(4)], total: 4 });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await call({ days: 7 });
    vi.unstubAllGlobals();
    expect((await response.json()).plan).toMatchObject({ matching: 4, alreadyGraded: 1, toGrade: 2, aiChecks: 2, limitedBy: "ai_checks" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("grades only the ungraded runs the plan allows once confirmed", async () => {
    backfillRuns.mockResolvedValueOnce({ rows: [run(1), run(2), run(3), run(4)], total: 4 }).mockResolvedValueOnce({ rows: [run(2), run(3)], total: 2 });
    const fetchMock = vi.fn(async () => Response.json({ evaluated: 1, results: [{ status: "failed", looksWrong: "The refund was refused." }] }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await call({ days: 7, confirm: true });
    vi.unstubAllGlobals();
    expect((await response.json()).result).toEqual({ graded: 2, failed: 0, skipped: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body)).toMatchObject({ backfillEvaluatorId: "e1", traceId: "r2", run: { steps: [{ output: "r2" }] } });
    expect(reported.mock.calls).toEqual([["p1", "r2", "The refund was refused."], ["p1", "r3", "The refund was refused."]]);
  });

  it("counts for someone who may only look, and refuses to grade", async () => {
    canChange = false;
    backfillRuns.mockResolvedValue({ rows: [run(1), run(2)], total: 2 });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const counted = await call({ days: 7 });
    const graded = await call({ days: 7, confirm: true });
    vi.unstubAllGlobals();
    expect(counted.status).toBe(200);
    expect(graded.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
