import { describe, expect, it } from "vitest";
import { SETTINGS_PAGES, backToAppHref, isSettingsPath, movedSettingsHref, settingsHref, settingsPageAt, settingsPageFor } from "./settings-pages";

describe("settings addresses", () => {
  it.each([
    [null, "general"], ["", "general"], ["General", "general"], ["nonsense", "general"], ["account", "account"],
    ["Members", "members"], ["Privacy", "data"], ["Data", "data"], ["Billing", "billing"], ["Usage", "billing"],
    ["API Keys", "api-keys"], ["api-keys", "api-keys"], ["LLM Connections", "ai"], ["Model Definitions", "model-prices"],
    ["MCP & CLI", "integrations"], ["Integrations", "integrations"], ["Notifications", "integrations"],
    ["Audit log", "audit-log"], ["Spend guard", "spend-guard"],
  ] as const)("?tab=%s opens %s", (tab, page) => {
    expect(settingsPageFor(tab)).toBe(page);
    expect(movedSettingsHref("p1", tab)).toBeNull();
  });

  it("opens every page by its own address", () => {
    for (const { id } of SETTINGS_PAGES) {
      const url = new URL(settingsHref("p1", id), "https://x.test");
      expect(settingsPageAt(url.pathname, url.searchParams.get("tab"))).toBe(id);
    }
  });

  it("sends the tabs that left settings to their own pages", () => {
    expect(movedSettingsHref("p1", "Spend alerts")).toBe("/dashboard/p1/alerts?section=budgets");
    expect(movedSettingsHref("p1", "Scores")).toBe("/dashboard/p1/scores/types");
    expect(movedSettingsHref("p1", "Batch Actions")).toBe("/dashboard/p1/batch-actions");
    expect(movedSettingsHref("p1", "constructor")).toBeNull();
  });

  it("keeps the query of an old address, such as Stripe's answer, but not its tab", () => {
    expect(settingsHref("p1", "billing", { checkout: "success", tab: "Usage", level: undefined })).toBe("/dashboard/p1/settings?tab=billing&checkout=success");
  });

  it("has somewhere to go for people without a project", () => {
    expect(settingsHref(null, "members")).toBe("/dashboard/organization-settings");
    expect(settingsHref(null, "account")).toBe("/dashboard/account");
    expect(settingsHref(null, "billing")).toBe("/dashboard/projects");
  });

  it("knows settings pages from the pages around them", () => {
    expect(["/dashboard/account", "/dashboard/organization-settings", "/dashboard/p1/settings"].every(isSettingsPath)).toBe(true);
    expect(["/dashboard", "/dashboard/p1", "/dashboard/p1/evaluation/settings", "/demo/settings", "/dashboard/settings"].some(isSettingsPath)).toBe(false);
  });
});

describe("back to app", () => {
  it("returns to the page the person came from, with its filters", () => {
    expect(backToAppHref("/dashboard/p1/tracing?range=7d", "p1", ["p1", "p2"])).toBe("/dashboard/p1/tracing?range=7d");
    expect(backToAppHref("/dashboard/projects", "p1", ["p1"])).toBe("/dashboard/projects");
  });

  it("goes to the project's home when another project was picked, or nothing usable was saved", () => {
    expect(backToAppHref("/dashboard/p1/tracing", "p2", ["p1", "p2"])).toBe("/dashboard/p2");
    for (const saved of [null, "https://evil.test", "//evil.test", "/dashboardx", "/dashboard/p1/settings?tab=billing", "/dashboard/account", "/dashboard/p1/billing?checkout=success", "/dashboard/p1/api-keys", "/dashboard/p1/settings/exports", "/dashboard/settings"]) {
      expect(backToAppHref(saved, "p1", ["p1"])).toBe("/dashboard/p1");
    }
    expect(backToAppHref(null, null, [])).toBe("/dashboard");
  });
});
