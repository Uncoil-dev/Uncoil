import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Footer } from "./footer";

describe("Footer", () => {
  it("exposes its link groups as a labelled navigation landmark that includes the legal pages", () => {
    const html = renderToStaticMarkup(createElement(Footer));
    const nav = html.match(/<nav aria-label="Footer"[\s\S]*?<\/nav>/)?.[0] ?? "";
    for (const href of ["/status", "/changelog", "/security", "/integrations", "/privacy", "/terms"]) {
      expect(nav).toContain(`href="${href}"`);
    }
  });

  it("links to the public ideas board so visitors can ask for a feature", () => {
    const html = renderToStaticMarkup(createElement(Footer));
    const nav = html.match(/<nav aria-label="Footer"[\s\S]*?<\/nav>/)?.[0] ?? "";
    expect(nav).toContain('href="https://github.com/Uncoil-dev/Uncoil/discussions/categories/ideas"');
    expect(nav).toContain(">Request a feature<");
  });
});
