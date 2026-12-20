// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Hero } from "./hero";

describe("Hero", () => {
  it("names the product and what it is in the page's one h1", () => {
    const html = renderToStaticMarkup(createElement(Hero));
    const h1s = html.match(/<h1[\s\S]*?<\/h1>/g) ?? [];
    expect(h1s).toHaveLength(1);
    const text = (h1s[0] ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(text).toContain("Uncoil");
    expect(text).toMatch(/AI agent observability/);
  });
});
