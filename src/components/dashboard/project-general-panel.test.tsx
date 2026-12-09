import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ProjectGeneralPanel, projectFacts } from "./project-general-panel";

describe("project general panel", () => {
  it("builds facts only from the project record and caps retention at the plan", () => {
    const facts = projectFacts({ planTier: "free", retentionDays: 365, redactionEnabled: true, redactionRules: ["email", "phone"] });
    expect(facts).toEqual([
      { label: "Keeps data", value: "30 days", tab: "Privacy" },
      { label: "Hides secrets", value: "On · 2 rules", tab: "Privacy" },
    ]);
    expect(projectFacts({ redactionEnabled: false })[1].value).toBe("Off");
    expect(projectFacts({ apiKeyLast4: "ab12", apiKeyStatus: "active" })[2]).toMatchObject({ value: "active · …ab12", tab: "API Keys" });
  });

  it("shows the name, the id to copy and one link per fact", () => {
    const html = renderToStaticMarkup(createElement(ProjectGeneralPanel, { projectId: "mh7f", name: "retry-test", onName: () => {}, onSave: () => {}, saving: false, notice: null, facts: projectFacts({ planTier: "pro", retentionDays: 7 }), onOpenTab: () => {} }));
    expect(html).toContain("retry-test");
    expect(html).toContain("7 days");
    expect(html).toContain("Open Privacy →");
    expect(html).toContain("Save name");
    expect(html).toContain('value="mh7f"');
    expect(html).toContain(">Copy<");
  });
});
