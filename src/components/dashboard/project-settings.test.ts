import { describe, expect, it } from "vitest";
import { validateSettings } from "./project-settings";

const base = {
  name: "Support agent",
  clientName: "",
  reportNotes: "",
  costThreshold: "5",
  maxDuration: "300",
  maxStall: "10",
  slackWebhookUrl: "",
  teamsWebhookUrl: "",
  redactionEnabled: false,
  redactionRules: [],
};

describe("validateSettings retention", () => {
  it("rejects a window longer than the plan keeps before saving", () => {
    expect(validateSettings({ ...base, retentionDays: "90", planTier: "free" })).toEqual({
      ok: false,
      error: "Your plan keeps data for 30 days at most",
    });
  });

  it("accepts a window within the plan and any window on plans without a limit", () => {
    expect(validateSettings({ ...base, retentionDays: "7", planTier: "free" }).ok).toBe(true);
    expect(validateSettings({ ...base, retentionDays: "365", planTier: "enterprise" }).ok).toBe(true);
  });
});

describe("validateSettings cost threshold", () => {
  it("rejects a blank cost threshold instead of saving it as 0", () => {
    expect(validateSettings({ ...base, costThreshold: "  ", retentionDays: "7" })).toEqual({
      ok: false,
      error: "Cost threshold must be a non-negative number",
    });
  });

  it("still allows an explicit 0 cost threshold", () => {
    expect(validateSettings({ ...base, costThreshold: "0", retentionDays: "7" }).ok).toBe(true);
  });
});
