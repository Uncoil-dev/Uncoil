import { describe, expect, it } from "vitest";
import { entryPathForProject } from "./onboarding-entry-router";

const base = { _id: "p1", apiKeyLastUsedAt: null, onboardingDismissedAt: null };

describe("entryPathForProject", () => {
  it("sends an empty, undismissed project to the install step", () => {
    expect(entryPathForProject(base, false)).toBe("/onboarding/install");
  });

  it("sends projects with data or a dismissed setup to tracing", () => {
    expect(entryPathForProject({ ...base, apiKeyLastUsedAt: 1 }, false)).toBe("/dashboard/p1/tracing");
    expect(entryPathForProject({ ...base, onboardingDismissedAt: 1 }, false)).toBe("/dashboard/p1/tracing");
    expect(entryPathForProject(base, true)).toBe("/dashboard/p1/tracing");
  });
});
