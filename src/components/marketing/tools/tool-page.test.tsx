// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ToolPage } from "./tool-page";

const faqs = [{ q: "Is it private?", a: "Yes, it runs in your browser." }];

describe("ToolPage", () => {
  const html = renderToStaticMarkup(
    createElement(
      ToolPage,
      { slug: "token-counter", title: "How many tokens?", lede: "Paste text.", toolEyebrow: "Eyebrow", toolTitle: "Count", steps: [{ title: "One", body: "Do it." }], faqs } as ComponentProps<typeof ToolPage>,
      createElement("div", { id: "widget" }),
    ),
  );

  it("puts the tool before the how-to and FAQ", () => {
    expect(html.indexOf('id="widget"')).toBeGreaterThan(-1);
    expect(html.indexOf('id="widget"')).toBeLessThan(html.indexOf("How it works"));
    expect(html.indexOf('id="widget"')).toBeLessThan(html.indexOf("Questions people ask"));
  });

  it("keeps FAQ and breadcrumb structured data", () => {
    expect(html).toContain("FAQPage");
    expect(html).toContain("BreadcrumbList");
    expect(html.match(/<h1/g)).toHaveLength(1);
  });
});
