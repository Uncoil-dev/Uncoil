import { describe, expect, it } from "vitest";
import { validateSettings } from "./project-settings";

const valid = {
  name: "Support agent",
  clientName: "",
  reportNotes: "",
  costThreshold: "5",
  maxDuration: "300",
  maxStall: "5",
  slackWebhookUrl: "",
  teamsWebhookUrl: "",
  redactionEnabled: true,
  redactionRules: [],
  retentionDays: "30",
};

describe("validateSettings", () => {
  it("accepts a complete form", () => {
    expect(validateSettings(valid)).toMatchObject({ ok: true });
  });

  it("rejects a blank cost threshold instead of saving it as 0", () => {
    expect(validateSettings({ ...valid, costThreshold: "  " })).toEqual({
      ok: false,
      error: "Cost threshold must be a non-negative number",
    });
  });

  it("still allows an explicit 0 cost threshold", () => {
    expect(validateSettings({ ...valid, costThreshold: "0" })).toMatchObject({ ok: true });
  });
});
