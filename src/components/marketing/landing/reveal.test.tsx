import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Reveal } from "./reveal";

describe("Reveal", () => {
  it("renders a div by default", () => {
    const html = renderToStaticMarkup(createElement(Reveal, { className: "x", children: "hi" }));
    expect(html).toMatch(/^<div class="x"/);
  });

  it("renders a list item so a list keeps its items as direct children", () => {
    const html = renderToStaticMarkup(
      createElement("ol", null, createElement(Reveal, { as: "li", className: "x", children: "one" }), createElement(Reveal, { as: "li", children: "two" })),
    );
    expect(html).toMatch(/^<ol><li class="x"[^>]*>one<\/li><li[^>]*>two<\/li><\/ol>$/);
  });
});
