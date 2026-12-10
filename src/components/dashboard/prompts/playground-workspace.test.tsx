import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NoKeyPanel } from "./playground-workspace";

describe("NoKeyPanel", () => {
  it("points to the project's LLM Connections settings", () => {
    const html = renderToStaticMarkup(createElement(NoKeyPanel, { projectId: "p1" }));
    expect(html).toContain("Connect a model to run this");
    expect(html).toContain('href="/dashboard/p1/settings/llm-connections"');
  });
});
