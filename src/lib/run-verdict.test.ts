import { describe, expect, it } from "vitest";
import { OLDER_CHECKS_NOT_READ, askPanelIntro, checkResultsFrom, runVerdict, type CheckResults } from "./run-verdict";
import { StatusCell } from "../components/dashboard/tracing/status-cell";

const none: CheckResults = { failed: [], passed: [] };
const verdict = (over: Partial<Parameters<typeof runVerdict>[0]> = {}) => runVerdict({ status: "completed", errorCount: 0, hasFailedStep: false, checks: none, ...over });
const lines = (v: ReturnType<typeof runVerdict>) => `${v.executionLine} ${v.outcomeLine}`;

describe("runVerdict", () => {
  it("A: failed execution with no failed step points at the missing step evidence", () => {
    const v = verdict({ status: "failed", errorCount: 1 });
    expect(v.execution).toBe("failed");
    expect(v.executionLine).toContain("no captured step recorded an error");
  });

  it("B: completed with a failed check keeps execution completed and names the check", () => {
    const v = verdict({ checks: { failed: ["refund amount"], passed: [] } });
    expect(v.execution).toBe("completed");
    expect(v.outcome).toBe("check_failed");
    expect(v.outcomeLine).toContain('"refund amount"');
    expect(lines(v)).not.toMatch(/no captured step/);
    expect(v.inspect).toContain("refund amount");
  });

  it("C: recovered with a failed check shows both", () => {
    const v = verdict({ recovered: true, checks: { failed: ["refund amount"], passed: [] } });
    expect(v.execution).toBe("recovered");
    expect(v.outcome).toBe("check_failed");
    expect(v.executionLine).toMatch(/recovered/);
    expect(v.needsAttention).toBe(true);
  });

  it("D: recovered with no failed checks does not imply an unresolved failure", () => {
    const v = verdict({ recovered: true, errorCount: 2 });
    expect(v.execution).toBe("recovered");
    expect(v.needsAttention).toBe(false);
    expect(lines(v)).not.toMatch(/failed/i);
  });

  it("E: completed with no check is not failed and only says the outcome is not verified", () => {
    const v = verdict();
    expect(v.outcome).toBe("unverified");
    expect(v.needsAttention).toBe(false);
    expect(v.outcomeLine).toMatch(/not verified/);
    expect(lines(v)).not.toMatch(/failed|incorrect|wrong/i);
  });

  it("F: a passing check says what was verified and never guarantees correctness", () => {
    const v = verdict({ checks: { failed: [], passed: ["grounded"] } });
    expect(v.outcome).toBe("check_passed");
    expect(v.outcomeLine).toContain('"grounded"');
    expect(v.outcomeLine).toMatch(/only what that check measures/);
    expect(lines(v)).not.toMatch(/correct(?!ion)|guarantee/i);
    expect(v.needsAttention).toBe(false);
  });

  it("G: mixed keeps both, failed first", () => {
    const v = verdict({ checks: { failed: ["tone"], passed: ["grounded"] } });
    expect(v.outcome).toBe("mixed");
    expect(v.outcomeLine.indexOf('"tone"')).toBeGreaterThanOrEqual(0);
    expect(v.outcomeLine.indexOf('"tone"')).toBeLessThan(v.outcomeLine.indexOf('"grounded"'));
  });

  it("H: loading or unavailable checks never claim there are no checks", () => {
    for (const checks of ["loading", "unavailable"] as const) {
      const v = verdict({ checks });
      expect(v.outcome).toBe(checks === "loading" ? "checks_loading" : "checks_unavailable");
      expect(v.outcomeLine).not.toMatch(/no check|not verified/i);
      expect(v.needsAttention).toBe(false);
    }
  });

  it("I: a running run is not reported as failed, even with errors or a failed check", () => {
    const v = verdict({ status: "running", errorCount: 1, checks: { failed: ["x"], passed: [] } });
    expect(v.execution).toBe("running");
    expect(v.needsAttention).toBe(false);
  });

  it("J: a failed step and a separate failed check both need attention", () => {
    const v = verdict({ status: "failed", errorCount: 1, hasFailedStep: true, checks: { failed: ["refund amount"], passed: [] } });
    expect(v.execution).toBe("failed");
    expect(v.outcome).toBe("check_failed");
    expect(v.executionLine).not.toMatch(/no captured step/);
    expect(v.needsAttention).toBe(true);
  });

  it("K: an unknown status with a summary error count never becomes a failed execution", () => {
    for (const status of [undefined, "", "weird"]) {
      const v = verdict({ status, errorCount: 3, hasFailedStep: false });
      expect(v.execution).toBe("unknown");
      expect(v.needsAttention).toBe(false);
      expect(lines(v)).not.toMatch(/failed/i);
    }
    expect(verdict({ status: undefined, errorCount: 1, hasFailedStep: true }).execution).toBe("unknown");
    expect(verdict({ status: "failed", errorCount: 0 }).execution).toBe("failed");
  });

  it("L: a recovered run with several failed checks names each one and flags incomplete evidence", () => {
    const v = verdict({ recovered: true, checks: { failed: ["accuracy", "tone"], passed: ["format"], incomplete: true } });
    expect(v.failedChecks).toEqual(["accuracy", "tone"]);
    expect(v.outcome).toBe("mixed");
    expect(v.outcomeLine).toContain('"accuracy", "tone"');
    expect(v.inspect).toContain("each failed check");
    expect(v.checksIncomplete).toBe(true);
    expect(verdict({ checks: { failed: ["accuracy"], passed: [] } }).checksIncomplete).toBe(false);
  });

  it("M: check results come from every failed name, falling back to the single older value", () => {
    expect(checkResultsFrom({ allFailed: ["accuracy", "tone"], failed: "accuracy", passed: ["format"] })).toEqual({ failed: ["accuracy", "tone"], passed: ["format"] });
    expect(checkResultsFrom({ failed: "accuracy" })).toEqual({ failed: ["accuracy"], passed: [] });
    expect(checkResultsFrom({ incomplete: true })).toEqual({ failed: [], passed: [], incomplete: true });
  });

  it("N: unread older checks are said in the outcome line and never read as all passed", () => {
    for (const checks of [{ failed: [], passed: ["grounded"] }, { failed: ["tone"], passed: ["grounded"] }, { failed: [], passed: [] }]) {
      const v = verdict({ checks: { ...checks, incomplete: true } });
      expect(v.outcomeLine).toContain(OLDER_CHECKS_NOT_READ);
      expect(v.outcomeLine).not.toMatch(/all checks passed/i);
    }
    expect(verdict({ checks: { failed: [], passed: ["grounded"] } }).outcomeLine).not.toContain(OLDER_CHECKS_NOT_READ);
  });

  it("O: the Ask AI intro says older check results were not read instead of a clean pass", () => {
    const intro = askPanelIntro({ failed: [], passed: ["grounded"], incomplete: true, checksLoaded: true });
    expect(intro).toContain(OLDER_CHECKS_NOT_READ);
    expect(intro).not.toMatch(/Quality checks passed/);
    expect(askPanelIntro({ failed: ["a", "b"], passed: [], incomplete: true, checksLoaded: true })).toContain(OLDER_CHECKS_NOT_READ);
    expect(askPanelIntro({ failed: [], passed: [], incomplete: true, checksLoaded: true })).toContain(OLDER_CHECKS_NOT_READ);
    expect(askPanelIntro({ failed: [], passed: ["grounded"], checksLoaded: true })).toMatch(/Quality checks passed/);
  });

  it("P: the status cell shows partial checks, not a passed state, when older results were not read", () => {
    const row = { errorCount: 0 };
    const partial = StatusCell({ row, passedChecks: ["grounded"], checksIncomplete: true }) as { props: { title: string; children: string } };
    expect(partial.props.title).toContain(OLDER_CHECKS_NOT_READ);
    expect(partial.props.children).not.toBe("passed");
    expect((StatusCell({ row, passedChecks: ["grounded"] }) as { props: { children: string } }).props.children).toBe("checks passed");
    const failed = StatusCell({ row, failedCheck: "tone", checksIncomplete: true }) as { props: { title: string } };
    expect(failed.props.title).toContain(OLDER_CHECKS_NOT_READ);
  });

  it("reports unknown execution when no status or error evidence exists, and avoids em dashes", () => {
    const v = verdict({ status: undefined });
    expect(v.execution).toBe("unknown");
    expect(lines(v)).not.toContain("—");
  });
});
