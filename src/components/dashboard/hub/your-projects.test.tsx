import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { YourProjects } from "./your-projects";

const projects = [{ _id: "p1", name: "support-agent" }, { _id: "p2", name: "research-bot" }];

describe("YourProjects", () => {
  it("links each card to its tracing page, shows today's numbers and a new-project card", () => {
    const html = renderToStaticMarkup(createElement(YourProjects, { projects, summaries: [
      { projectId: "p1", runsToday: 12, costToday: 0.42, failedToday: 3, monthCost: 5, lastActivityAt: null },
      { projectId: "p2", runsToday: 0, costToday: 0, failedToday: 0, monthCost: 0, lastActivityAt: null },
    ] }));
    expect(html).toContain('href="/dashboard/p1/tracing"');
    expect(html).toContain('href="/dashboard/p2/tracing"');
    expect(html).toContain("support-agent");
    expect(html).toContain(">12<");
    expect(html).toContain("No runs yet");
    expect(html).toContain('href="/onboarding/project"');
  });

  it("shows a placeholder, not zeros, while numbers load", () => {
    const html = renderToStaticMarkup(createElement(YourProjects, { projects, summaries: undefined }));
    expect(html).not.toContain("Runs today");
  });
});
