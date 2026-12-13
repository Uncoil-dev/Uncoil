import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TableOfContents } from "./table-of-contents";

const body = [
  { _type: "block", style: "h2", children: [{ text: "Setup" }] },
  { _type: "block", style: "h3", children: [{ text: "Install" }] },
];

describe("TableOfContents", () => {
  it("names its nav landmark so it stands apart from the site menus", () => {
    const html = renderToStaticMarkup(createElement(TableOfContents, { body }));
    expect(html).toMatch(/^<nav aria-label="On this page">/);
  });
});

describe("articleParts", () => {
  it("splits the article at its second-level headings and counts the words under each", async () => {
    const Markdoc = (await import("@markdoc/markdoc")).default;
    const { articleParts } = await import("./article-parts");
    const content = Markdoc.transform(Markdoc.parse("Intro words here.\n\n## First part\n\none two three\n\n### Inside\n\nfour\n\n## Second part\n\nfive six")) as import("@markdoc/markdoc").Tag;
    expect(articleParts(content)).toEqual([
      { id: "first-part", title: "First part", words: 5 },
      { id: "second-part", title: "Second part", words: 2 },
    ]);
  });
});
