import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NAV_MENUS } from "../landing/nav-links";
import { FINE_PRINT, FOOTER_GROUPS } from "./links";
import { MenuPanel } from "./menu-panel";
import { SiteFooter } from "./site-footer";

describe("site footer", () => {
  const html = renderToStaticMarkup(createElement(SiteFooter));

  it("lists every footer group inside one labelled navigation landmark", () => {
    const nav = html.match(/<nav aria-label="Footer"[\s\S]*?<\/nav>/)?.[0] ?? "";
    for (const [, links] of FOOTER_GROUPS) {
      for (const [label, href] of links) expect(nav, label).toContain(`href="${href}"`);
    }
  });

  it("keeps the legal pages and the former-name notice", () => {
    for (const [, href] of FINE_PRINT) expect(html).toContain(`href="${href}"`);
    expect(html).toContain("formerly Tracify – not affiliated with Tracify GmbH");
  });
});

describe("desktop menu panel", () => {
  it.each(Object.entries(NAV_MENUS))("%s fills its sheet of boxes and links its featured page", (_name, menu) => {
    const html = renderToStaticMarkup(createElement(MenuPanel, { menu, onPick: () => {} }));
    // Two full rows of three, so no box in the sheet is left empty.
    expect(menu.links.length).toBe(6);
    for (const [title, , href] of menu.links) {
      expect(html).toContain(`href="${href}"`);
      expect(html).toContain(title);
    }
    expect(html).toContain(`href="${menu.feature.href}"`);
  });
});
