import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_JUDGE_STEPS, judgeRun } from "./judge-steps";

const store = vi.hoisted(() => ({ spans: [] as object[], labels: [] as Array<Record<string, unknown>>, flagged: [] as unknown[] }));
vi.mock("@/lib/inngest", () => ({ inngest: { createFunction: () => ({}), send: async () => {} } }));
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ mutation: async (_name: unknown, args: { runIds: string[] }) => { store.flagged.push(...args.runIds); } }) }));
vi.mock("@/lib/tinybird", () => ({ getSpansForRun: async () => store.spans, storedStepCount: async () => 7, insertRunLabels: async (rows: Array<Record<string, unknown>>) => { store.labels.push(...rows); } }));
const { MAX_RUN_TO_GRADE_BYTES, reportWrongAnswer, runToGrade } = await import("./judge-run");

const at = (second: number) => new Date(Date.UTC(2026, 11, 20, 12, 0, second)).toISOString();
const span = (spanId: string, spanType: string, second: number, more = {}) => ({ spanId, spanType, createdAt: at(second), toolName: "", input: "", output: "", ...more });
const run = (toolOutput: string) => [
  span("m1", "llm_call", 0, { input: "System: You help.\nUser: Refund me", output: "calls refund" }),
  span("t1", "tool", 1, { toolName: "refund", input: '{"order":"A1","card":"4111 1111 1111 1111"}', output: toolOutput }),
  span("m2", "llm_call", 2, { input: "the same again with the tool result", output: "Done, refunded." }),
  span("end", "run_end", 3, { input: "Refund me", output: "Done, refunded." }),
];

describe("judgeRun", () => {
  it("gives the question's context once, the tool steps in order, and hides what is personal or secret", () => {
    const given = judgeRun(run('{"password":"hunter2hunter2","dob":"03.02.1990","arrives":"21.11.2026"}').reverse(), "end");
    expect(given.conversation).toContain("User: Refund me");
    expect(given.steps.map((step) => step.tool)).toEqual(["refund"]);
    expect(JSON.stringify(given)).not.toMatch(/4111|hunter2|1990/);
    expect(given.steps[0]!.output).toContain("21.11.2026");
  });

  it("hides a secret that a cut would have split", () => {
    const key = `${"-----BEGIN "}PRIVATE KEY-----\n${"MIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n".repeat(120)}-----END PRIVATE KEY-----`;
    expect(JSON.stringify(judgeRun(run("log line\n".repeat(600) + key), "end"))).not.toContain("MIIEvQ");
  });

  it("reads the last model call when the tools were not recorded as steps", () => {
    expect(judgeRun(run("ok").filter((item) => item.spanType !== "tool"), "end")).toEqual({ conversation: "the same again with the tool result", steps: [] });
  });

  it("tells the judge when the agent's instructions were not recorded", () => {
    expect(judgeRun(run("ok"), "end").recordingGap).toBeUndefined();
    expect(judgeRun(run("ok").filter((item) => item.spanType !== "llm_call"), "end").recordingGap).toContain("not recorded");
    const onlyQuestion = run("ok");
    onlyQuestion[0]!.input = "Refund me";
    expect(judgeRun(onlyQuestion, "end").recordingGap).toContain("not recorded");
  });

  it("names figures of the answer that stand only in text it cut away, not ones the agent made up", () => {
    const spans = run(`${"filler ".repeat(200)}limit 4,750 ${"filler ".repeat(400)}`);
    spans.at(-1)!.output = "The limit is 4750, and 8613 for teams.";
    spans[2]!.output = "I think 8613 for teams.";
    const given = judgeRun(spans, "end");
    expect(given.steps[0]!.output).not.toContain("4,750");
    expect(given.figuresFoundElsewhere).toEqual(["4750"]);
    expect(judgeRun(run("limit 20"), "end").figuresFoundElsewhere).toBeUndefined();
    // A figure the model wrote itself, as a tool input or in an earlier turn, comes back in the next model input. That is no source.
    const echoed = run("ok");
    echoed[1]!.input = '{"amount":8613}';
    echoed[2]!.input = "earlier: I guess 5127. refund(8613) gave ok";
    echoed[0]!.output = "I guess 5127";
    echoed.at(-1)!.output = "It is 8613 or 5127.";
    expect(judgeRun(echoed, "end").figuresFoundElsewhere).toBeUndefined();
  });

  it("stays small on a long run and says what it left out", () => {
    const given = judgeRun(Array.from({ length: 60 }, (_, i) => span(`t${i}`, "tool", i % 60, { toolName: `tool${i}`, input: "i".repeat(9_000), output: "o".repeat(90_000) })), "end");
    expect(given.steps).toHaveLength(MAX_JUDGE_STEPS);
    expect(given.steps.at(-1)).toMatchObject({ n: 60, tool: "tool59" });
    expect(given.earlierStepsLeftOut).toBe(60 - MAX_JUDGE_STEPS);
    expect(JSON.stringify(given).length).toBeLessThan(45_000);
  });
});

describe("runToGrade", () => {
  it("leaves out the oldest steps when a run is too big, and says how many", async () => {
    store.spans = [...Array.from({ length: 30 }, (_, i) => span(`t${i}`, "tool", i, { toolName: `tool${i}`, input: "予約".repeat(900), output: "確認".repeat(900) })), span("end", "run_end", 40, { output: "Done." })];
    const text = (await runToGrade("p1", "r1"))!;
    const given = JSON.parse(text);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(MAX_RUN_TO_GRADE_BYTES);
    expect(given.steps.at(-1).tool).toBe("tool29");
    expect(given.steps.length + given.earlierStepsLeftOut).toBe(30);
  });

  it("says why a failed run has no answer", async () => {
    store.spans = [span("end", "run_end", 1, { input: "Refund me", errorMessage: "model overloaded" })];
    expect(JSON.parse((await runToGrade("p1", "r1"))!)).toMatchObject({ output: "", error: "model overloaded" });
  });
});

describe("reportWrongAnswer", () => {
  beforeEach(() => { store.labels = []; store.flagged = []; });

  it("puts the run on the Failures page and counts it for the alert", async () => {
    store.spans = run('{"status":"ok"}');
    await reportWrongAnswer("p1", "r1", "The refund step never finished.");
    expect(store.labels).toEqual([expect.objectContaining({ runId: "r1", failureType: "possible_wrong_answer", failureSource: "ai_check", evidenceSpanId: "end", evidence: "Your AI check: The refund step never finished.", steps: 7 })]);
    expect(store.flagged).toEqual(["r1"]);
  });

  it("points at the step the judge named, and at the answer when that step does not exist", async () => {
    store.spans = run('{"status":"refused"}');
    await reportWrongAnswer("p1", "r5", "Step 1 (refund): it was refused, but the answer says refunded.");
    await reportWrongAnswer("p1", "r6", "Step 9 (refund): refused.");
    await reportWrongAnswer("p1", "r7", "No step: nothing in the run backs the answer.");
    expect(store.labels.map((label) => label.evidenceSpanId)).toEqual(["t1", "end", "end"]);
  });

  it("counts a run the rules gave another type, keeps that type, and hides what a reason quotes", async () => {
    store.spans = run('{"status":"ok"}').map((item) => (item.spanId === "t1" ? { ...item, errorType: "HTTPError", errorMessage: "503" } : item));
    await reportWrongAnswer("p1", "r3", "Said done.");
    expect([store.labels, store.flagged]).toEqual([[], ["r3"]]);
    store.spans = run('{"status":"ok"}');
    await reportWrongAnswer("p1", "r4", "It wrote to ana@example.com.");
    expect(store.labels[0]!.evidence).toBe("Your AI check: It wrote to [REDACTED_EMAIL].");
  });

  it("leaves a run that failed with an error as it is", async () => {
    store.spans = [span("e", "error", 0, { errorType: "TimeoutError", errorMessage: "timed out" })];
    await reportWrongAnswer("p1", "r2", "No answer.");
    expect([store.labels, store.flagged]).toEqual([[], []]);
  });
});
