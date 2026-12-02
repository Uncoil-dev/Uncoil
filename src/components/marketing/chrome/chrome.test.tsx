// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NAV_MENUS } from "../landing/nav-links";
import { FINE_PRINT, FOOTER_GROUPS, GOOGLE_FAVORITES_URL } from "./links";
import { MenuPanel } from "./menu-panel";
import { ICON_SIZE, MENU_ICONS, iconFor } from "./page-icons";
import { PhoneMenu } from "./phone-menu";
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

  it("offers a plain link that adds the site to Google favorites in a new tab", () => {
    expect(GOOGLE_FAVORITES_URL).toBe("https://www.google.com/preferences/favorites?q=uncoil.dev");
    const link = html.match(/<a[^>]*href="https:\/\/www\.google\.com\/preferences\/favorites[^"]*"[^>]*>[\s\S]*?<\/a>/)?.[0] ?? "";
    expect(link).toContain('target="_blank"');
    expect(link).toContain('rel="noopener noreferrer"');
    expect(link).toContain("Add Uncoil to your Google favorites");
    expect(html).not.toContain("<script");
  });
});

describe("desktop menu panel", () => {
  it.each(Object.entries(NAV_MENUS))("%s fills its sheet of boxes and links its featured page", (name, menu) => {
    const html = renderToStaticMarkup(createElement(MenuPanel, { name, menu, onPick: () => {} }));
    // Two full rows of three, so no box in the sheet is left empty.
    expect(menu.links.length).toBe(6);
    for (const [title, , href] of menu.links) {
      expect(html).toContain(`href="${href}"`);
      expect(html).toContain(title);
    }
    expect(html).toContain(`href="${menu.feature.href}"`);
  });
});

describe("page icons", () => {
  const pages = Object.entries(NAV_MENUS).flatMap(([name, menu]) => menu.links.map(([title], i) => ({ name, title, icon: iconFor(name, i) })));

  it("gives every page in the menus a picture of its own", () => {
    const drawn = pages.map((p) => p.icon.join("\n"));
    expect(new Set(drawn).size).toBe(pages.length);
    for (const [name, menu] of Object.entries(NAV_MENUS)) expect(MENU_ICONS[name]?.length, name).toBe(menu.links.length);
  });

  it("draws each icon on the full 12 by 12 grid in the two sprite colours", () => {
    for (const icons of Object.values(MENU_ICONS)) {
      for (const icon of icons) {
        expect(icon).toHaveLength(ICON_SIZE);
        for (const row of icon) expect(row).toMatch(/^[.#y]{12}$/);
      }
    }
  });
});

describe("phone menu", () => {
  it("opens on the section of the current page and marks that page", () => {
    const html = renderToStaticMarkup(createElement(PhoneMenu, { currentPath: "/docs/python", signedIn: false, onClose: () => {} }));
    for (const [, , href] of NAV_MENUS.Developers.links) expect(html).toContain(`href="${href}"`);
    expect(html).toMatch(/aria-current="page"[^>]*href="\/docs\/python"|href="\/docs\/python"[^>]*aria-current="page"/);
    expect(html).not.toContain(`href="${NAV_MENUS.Company.links[0][2]}"`);
    expect(html).toContain('href="/pricing"');
  });
});
