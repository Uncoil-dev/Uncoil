import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Reveal } from "./reveal";

describe("Reveal", () => {
  it("renders a div by default", () => {
    const html = renderToStaticMarkup(<Reveal className="x">hi</Reveal>);
    expect(html).toMatch(/^<div class="x"/);
  });

  it("renders a list item so a list keeps its items as direct children", () => {
    const html = renderToStaticMarkup(
      <ol>
        <Reveal as="li" className="x">one</Reveal>
        <Reveal as="li">two</Reveal>
      </ol>,
    );
    expect(html).toMatch(/^<ol><li class="x"[^>]*>one<\/li><li[^>]*>two<\/li><\/ol>$/);
  });
});
