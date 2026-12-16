import { describe, expect, it } from "vitest";
import { lastStepHref, traceReceipt } from "./quickstart-guide";

describe("quickstart last step link", () => {
  it("opens the arrived run, with its id encoded for the URL", () => {
    expect(lastStepHref("p1", "run/42 a")).toBe("/dashboard/p1/tracing/run%2F42%20a");
  });

  it("opens tracing while no run has arrived", () => {
    expect(lastStepHref("p1")).toBe("/dashboard/p1/tracing");
  });
});

it("distinguishes previous traces from a run received during setup", () => {
  expect(traceReceipt(undefined, 5000)).toBe("Waiting for first trace");
  expect(traceReceipt({ _creationTime: 4000 }, 5000)).toBe("Previous trace");
  expect(traceReceipt({ _creationTime: 6000 }, 5000)).toBe("Trace received");
});
