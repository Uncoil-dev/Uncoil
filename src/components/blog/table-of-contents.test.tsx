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

describe("ReaderToc", () => {
  it("marks the first part as the one being read before any scrolling", async () => {
    const { ReaderToc } = await import("./reader-toc");
    const html = renderToStaticMarkup(createElement(ReaderToc, { items: [{ id: "setup", title: "Setup" }, { id: "install", title: "Install" }] }));
    expect(html).toMatch(/^<nav aria-label="On this page"/);
    expect(html).toContain('href="#setup" aria-current="true"');
    expect(html).not.toContain('href="#install" aria-current');
  });
});
