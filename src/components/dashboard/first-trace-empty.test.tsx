import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FirstTraceEmpty } from "./first-trace-empty";

describe("FirstTraceEmpty", () => {
  it("links the troubleshooting checklist for projects that see no traces", () => {
    const html = renderToStaticMarkup(createElement(FirstTraceEmpty, { projectId: "p1", title: "t", description: "d" }));
    expect(html).toContain('href="/docs/troubleshooting"');
    expect(html).toContain("/dashboard/p1/quickstart");
  });
});
