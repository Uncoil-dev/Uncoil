import { describe, expect, it } from "vitest";
import { getOpenRun, readSavedRun, runQuestions, setOpenRun } from "./open-run";

const run = (id: string) => ({ projectId: "p1", id, name: "refund-agent", failed: true });

describe("the open run", () => {
  it("is not cleared by a panel that closes after the next one opened", () => {
    const closeA = setOpenRun(run("a"));
    const closeB = setOpenRun(run("b"));
    closeA();
    expect(getOpenRun()?.id).toBe("b");
    closeB();
    expect(getOpenRun()).toBeNull();
  });

  it("offers questions about the failure only when the run failed", () => {
    const failed = runQuestions({ failed: true, failedStep: "issue_refund" });
    expect(failed[0]).toMatchObject({ prompt: "Why did this run fail?", sub: "It stopped at issue_refund" });
    expect(runQuestions({ failed: false }).some((question) => /fail|error|fix/i.test(question.prompt))).toBe(false);
  });

  it("comes back from a saved chat, and broken saved data does not", () => {
    expect(readSavedRun(JSON.parse(JSON.stringify(run("a"))))).toMatchObject({ projectId: "p1", id: "a", failed: true });
    for (const bad of [undefined, null, "a", { id: "a" }, { projectId: "p1", id: 4 }]) expect(readSavedRun(bad)).toBeNull();
  });
});
