import { describe, expect, it } from "vitest";
import { firstTraceProperties, isSetupCheckRun, latestAgentRun, minutesToFirstTrace } from "./onboarding-runs.ts";

describe("isSetupCheckRun", () => {
  it.each([
    ["onboarding-3f2a9c1e-8b7d-4e21-9a0f-1c2d3e4f5a6b", true],
    ["doctor_9f8e7d6c5b4a3210", true],
    ["test_trace_9f8e7d6c5b4a3210", true],
    ["kept_3f2a9c1e-8b7d-4e21-9a0f-1c2d3e4f5a6b", true],
    ["run_9f8e7d6c5b4a3210", false],
    ["support-agent-42", false],
    ["my-doctor_run", false],
  ])("treats %s as a setup check: %s", (runId, expected) => {
    expect(isSetupCheckRun(runId)).toBe(expected);
  });
});

describe("latestAgentRun", () => {
  it("finds no agent run when only setup checks arrived", () => {
    expect(latestAgentRun([{ runId: "onboarding-abc" }, { runId: "doctor_123" }])).toBeNull();
  });

  it("returns the newest run the agent sent from a newest-first list", () => {
    const runs = [{ runId: "onboarding-abc" }, { runId: "run_b" }, { runId: "doctor_123" }, { runId: "run_a" }];
    expect(latestAgentRun(runs)).toEqual({ runId: "run_b" });
  });
});

describe("firstTraceProperties", () => {
  it("keeps the source as the agent when a test span was accepted earlier", () => {
    const props = firstTraceProperties({ elapsedSeconds: 75, secondsSinceSignup: 400, probeAccepted: true, region: "eu" });
    expect(props.source).toBe("agent");
    expect(props.probe_accepted).toBe(true);
    expect(props.elapsed_seconds).toBe(75);
  });
});

describe("minutesToFirstTrace", () => {
  const created = Date.parse("2026-12-01T10:00:00Z");

  it("rounds the gap between project creation and the first run to a tenth of a minute", () => {
    expect(minutesToFirstTrace(created, created + 4 * 60_000 + 20_000)).toBe(4.3);
  });

  it("is null when there is no run yet or a timestamp is missing or unusable", () => {
    expect(minutesToFirstTrace(created, null)).toBeNull();
    expect(minutesToFirstTrace(undefined, created)).toBeNull();
    expect(minutesToFirstTrace(created, Number.NaN)).toBeNull();
  });

  it("never reports a negative time when the run predates the recorded creation", () => {
    expect(minutesToFirstTrace(created, created - 5_000)).toBe(0);
  });
});
