import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("convex/react", () => ({ useMutation: () => async () => undefined, useQuery: () => ({ name: "Refund agent" }) }));
import { FirstTraceEmpty } from "./first-trace-empty";

const render = (onSampleLoaded?: () => void) => renderToStaticMarkup(createElement(FirstTraceEmpty, { projectId: "p1", title: "No traces yet", line: "Run it once.", onSampleLoaded }));

describe("FirstTraceEmpty", () => {
  it("has one main button, and links to the setup steps and to help for a run that never appears", () => {
    const html = render();
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain("Copy setup prompt");
    expect(html).toContain('href="/dashboard/p1/quickstart"');
    expect(html).toContain('href="/docs/troubleshooting#the-run-never-appears"');
  });

  it("offers sample data beside a sample run only where the page can fill itself", () => {
    expect(render()).not.toContain("Sample run");
    const html = render(() => undefined);
    expect(html).toContain("Sample run");
    expect(html).toContain("Load sample data");
    expect(html).not.toContain("Look around the sample project");
  });
});
