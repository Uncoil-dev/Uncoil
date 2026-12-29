import { describe, expect, it } from "vitest";
import { validatePrivacySettings } from "./settings-tabs";

describe("validatePrivacySettings", () => {
  it("rejects retention beyond the plan limit", () => {
    expect(validatePrivacySettings({ redactionEnabled: true, redactionRules: ["email"], retentionDays: "31", planTier: "free" }).ok).toBe(false);
  });

  it("returns the values to save for a valid form", () => {
    expect(validatePrivacySettings({ redactionEnabled: false, redactionRules: ["email"], retentionDays: "5", planTier: "free" })).toEqual({
      ok: true,
      value: { redactionEnabled: false, redactionRules: ["email"], retentionDays: 5 },
    });
  });

  it("rejects an empty rule list while redaction is on, but allows it when off", () => {
    const on = validatePrivacySettings({ redactionEnabled: true, redactionRules: [], retentionDays: "5", planTier: "free" });
    expect(on).toEqual({ ok: false, error: "Select at least one rule, or turn redaction off" });
    expect(validatePrivacySettings({ redactionEnabled: false, redactionRules: [], retentionDays: "5", planTier: "free" }).ok).toBe(true);
  });

  it.each(["", "0", "1.5", "abc", "3651"])("rejects retention %j", (retentionDays) => {
    expect(validatePrivacySettings({ redactionEnabled: true, redactionRules: ["email"], retentionDays, planTier: "enterprise" }).ok).toBe(false);
  });

  it("reads an empty experiments field as keep, and caps a number at the plan", () => {
    const base = { redactionEnabled: false, redactionRules: [], retentionDays: "5", planTier: "free" };
    expect(validatePrivacySettings({ ...base, experimentRetentionDays: " " })).toMatchObject({ ok: true, value: { experimentRetentionDays: null } });
    expect(validatePrivacySettings({ ...base, experimentRetentionDays: "14" })).toMatchObject({ ok: true, value: { experimentRetentionDays: 14 } });
    expect(validatePrivacySettings({ ...base, experimentRetentionDays: "31" })).toEqual({ ok: false, error: "Your plan keeps experiments for 30 days at most" });
    expect(validatePrivacySettings({ ...base, experimentRetentionDays: "0" }).ok).toBe(false);
  });
});
