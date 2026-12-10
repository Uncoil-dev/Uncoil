import { describe, expect, it } from "vitest";
import type { PromptVersion } from "@/lib/tinybird";
import { previousPrompt, versionChange, versionsRequest } from "./versions-panel";

const version = (patch: Partial<PromptVersion>): PromptVersion => ({ id: "v", number: 1, startedAt: "2026-12-09T00:00:00.000Z", prompts: [], runs: 10, successRate: 0.9, p50DurationMs: 2000, avgCostUsd: 0.01, sampleRunId: "r", ...patch });

describe("versionChange", () => {
  it("reads higher success as better and slower or costlier runs as worse", () => {
    const before = version({}), after = version({ successRate: 0.95, p50DurationMs: 3000, avgCostUsd: 0.005 });
    expect(versionChange(before, after, "success")).toEqual({ text: "+5.0 pts", tone: "better" });
    expect(versionChange(before, after, "duration")).toEqual({ text: "+50%", tone: "worse" });
    expect(versionChange(before, after, "cost")).toEqual({ text: "−50%", tone: "better" });
  });

  it("calls small moves the same and has nothing to say when a side has no runs", () => {
    expect(versionChange(version({}), version({ successRate: 0.905, p50DurationMs: 2050 }), "success")).toEqual({ text: "same", tone: "same" });
    expect(versionChange(version({}), version({ p50DurationMs: 2050 }), "duration")).toEqual({ text: "same", tone: "same" });
    expect(versionChange(version({ runs: 0 }), version({}), "cost")).toBeNull();
  });
});

describe("versionsRequest", () => {
  it("drops paging and the picked version so the panel keeps every version to switch between", () => {
    const query = new URLSearchParams({ version: "abc", page: "2", status: "error", from: "0", to: "90000" });
    expect(Object.fromEntries(new URLSearchParams(versionsRequest(query)))).toEqual({ status: "error", from: "-30000", to: "60000" });
  });
});

describe("previousPrompt", () => {
  it("finds what a step said in the latest earlier version that changed it", () => {
    const prompt = (step: string, preview: string) => ({ id: preview, step, preview });
    const versions = [version({ prompts: [prompt("gpt", "v3")] }), version({ prompts: [prompt("mini", "m2")] }), version({ prompts: [prompt("gpt", "v1"), prompt("mini", "m1")] })];
    expect(previousPrompt(versions, "gpt")?.preview).toBe("v1");
    expect(previousPrompt(versions, "judge")).toBeNull();
  });
});
