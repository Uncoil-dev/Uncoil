import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("convex/react", () => ({ useQuery: () => ({ name: "Refund agent" }) }));
import { FirstTraceEmpty } from "./first-trace-empty";

describe("FirstTraceEmpty", () => {
  it("links the troubleshooting checklist for projects that see no traces", () => {
    const html = renderToStaticMarkup(createElement(FirstTraceEmpty, { projectId: "p1", title: "t", description: "d" }));
    expect(html).toContain('href="/docs/troubleshooting"');
    expect(html).toContain("/dashboard/p1/quickstart");
  });

  it("opens a coding agent with the setup prompt for this project already typed in", () => {
    const html = renderToStaticMarkup(createElement(FirstTraceEmpty, { projectId: "p1", title: "t", description: "d" }));
    const claude = html.match(/href="(claude-cli:\/\/open\?q=[^"]+)"/)?.[1] ?? "";
    expect(decodeURIComponent(claude.replace(/&amp;/g, "&"))).toContain("/dashboard/p1/tracing");
    expect(decodeURIComponent(claude.replace(/&amp;/g, "&"))).toContain('choose the project "Refund agent"');
    expect(html).toContain("https://cursor.com/link/prompt?text=");
    expect(html).toContain("Copy prompt");
  });
});
