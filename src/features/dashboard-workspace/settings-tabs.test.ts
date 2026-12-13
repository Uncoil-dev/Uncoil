import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveSettingsTab, settingsTabHref, SETTINGS_TAB_GROUPS, validatePrivacySettings } from "./settings-tabs";

const tabs = ["General", "Members", "Data", "API Keys", "Audit log"];

describe("resolveSettingsTab", () => {
  it("matches a tab name regardless of case", () => {
    expect(resolveSettingsTab("members", tabs)).toBe("Members");
    expect(resolveSettingsTab("api keys", tabs)).toBe("API Keys");
    expect(resolveSettingsTab("Audit Log", tabs)).toBe("Audit log");
  });

  it("falls back to General for a missing or unknown tab", () => {
    expect(resolveSettingsTab(null, tabs)).toBe("General");
    expect(resolveSettingsTab("billing", tabs)).toBe("General");
  });
});

describe("project settings tabs", () => {
  it("lists Privacy under Project so redaction and retention are reachable", () => {
    const project = SETTINGS_TAB_GROUPS.find((group) => group.label === "Project");
    expect(project?.items).toContain("Privacy");
    expect(resolveSettingsTab("privacy", SETTINGS_TAB_GROUPS.flatMap((group) => group.items))).toBe("Privacy");
  });
});

describe("settingsTabHref", () => {
  it("sends the old billing page to the Billing tab and keeps the Stripe return flags", () => {
    expect(settingsTabHref("p1", "Billing", { checkout: "success", topup: ["success"] })).toBe("/dashboard/p1/settings?checkout=success&topup=success&tab=Billing");
  });

  it("opens a tab that lives in the settings menu", () => {
    const all = SETTINGS_TAB_GROUPS.flatMap((group) => group.items);
    for (const tab of ["Billing", "Usage", "API Keys"]) expect(resolveSettingsTab(tab, all)).toBe(tab);
    expect(settingsTabHref("p1", "API Keys", {})).toBe("/dashboard/p1/settings?tab=API+Keys");
  });
});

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

describe("settings layout on phones", () => {
  it("keeps the section menu a single scrolling row instead of a two-column grid", () => {
    const css = readFileSync(join(__dirname, "captured-workspace.css"), "utf8");
    const phone = css.slice(css.indexOf("@media(max-width:700px){.captured-workspace-header"));
    expect(phone).toContain(".captured-settings{grid-template-columns:1fr;padding:12px}");
    expect(phone).not.toContain(".captured-settings nav{display:grid");
  });
});
