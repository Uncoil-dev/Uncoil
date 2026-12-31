import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { QuickstartGuide } from "./quickstart-guide";

vi.mock("@/components/onboarding/use-live-project", async () => {
  const { NAME_STATE } = await import("@/components/onboarding/live-state");
  return {
    useLiveProject: () => ({
      project: { name: "Order helper" }, run: null, settled: true, details: null,
      window: { state: NAME_STATE },
      connect: { projectId: "p1", apiKey: "", sdk: null, tab: "agent", onTab: () => {}, onPickSdk: () => {}, onCopied: () => {} },
    }),
  };
});

describe("QuickstartGuide", () => {
  it("offers to mail the setup on a phone, where the prompt can't be pasted into a coding agent", () => {
    const html = renderToStaticMarkup(createElement(QuickstartGuide, { projectId: "p1" }));
    expect(html).toContain("Email me the setup");
    expect(html).toContain("Copy setup prompt");
  });
});
