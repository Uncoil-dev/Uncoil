// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NAV_MENUS } from "../landing/nav-links";
import { FINE_PRINT, FOOTER_GROUPS, GOOGLE_FAVORITES_URL } from "./links";
import { MenuPanel } from "./menu-panel";
import { spreadFrom } from "./logo-form";
import { ICON_SIZE, MENU_ICONS, iconFor } from "./page-icons";
import { PhoneMenu } from "./phone-menu";
import { SiteFooter } from "./site-footer";
import { MainLandmark, SkipLink } from "./main-landmark";
import { underNav } from "./nav-slide";
import { integrationPages, isIndexedIntegration } from "@/lib/seo-pages";
import { SOCIAL_PROFILES } from "@/lib/about";

describe("site footer", () => {
  const html = renderToStaticMarkup(createElement(SiteFooter));

  it("lists every footer group inside one labelled navigation landmark", () => {
    const nav = html.match(/<nav aria-label="Footer"[\s\S]*?<\/nav>/)?.[0] ?? "";
    for (const [, links] of FOOTER_GROUPS) {
      for (const [label, href] of links) expect(nav, label).toContain(`href="${href}"`);
    }
  });

  it("links the startups page and the best-tools list so they are not orphans", () => {
    const nav = html.match(/<nav aria-label="Footer"[\s\S]*?<\/nav>/)?.[0] ?? "";
    expect(nav).toContain('href="/startups"');
    expect(nav).toContain('href="/best-llm-observability-tools"');
  });

  it("links only integration pages that search engines may index", () => {
    const footerIntegrations = FOOTER_GROUPS.flatMap(([, links]) => links.map(([, href]) => href)).filter((href) => href.startsWith("/integrations/"));
    expect(footerIntegrations.length).toBeGreaterThan(0);
    for (const href of footerIntegrations) {
      const page = integrationPages.find((p) => `/integrations/${p.slug}` === href);
      expect(page, href).toBeDefined();
      expect(isIndexedIntegration(page!), href).toBe(true);
    }
  });

  it("keeps the legal pages and leaves the former-name notice to the About page", () => {
    for (const [, href] of FINE_PRINT) expect(html).toContain(`href="${href}"`);
    expect(html).not.toContain("Tracify");
  });

  it("links each Uncoil social account by name, opening in a new tab", () => {
    for (const [label, url] of SOCIAL_PROFILES) {
      const start = html.lastIndexOf("<a", html.indexOf(`href="${url}"`));
      const link = start < 0 ? "" : html.slice(start, html.indexOf("</a>", start) + 4);
      expect(link, label).toContain(`>${label}<`);
      expect(link, label).toContain('rel="noopener noreferrer"');
    }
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

describe("footer logo yellow spread", () => {
  // A loose cluster of dots plus one stray speck far away from the rest.
  let seed = 3;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const points = [...Array.from({ length: 400 }, () => ({ x: rand() * 300, y: rand() * 120 })), { x: 900, y: 60 }];
  const { gen, parent, generations } = spreadFrom(points, 0, 30);
  const count = (g: number) => gen.filter((v) => v === g).length;

  it("starts with one yellow dot that catches one more, then grows", () => {
    expect([count(0), count(1)]).toEqual([1, 1]);
    expect(count(2)).toBe(4);
    expect(count(3)).toBeGreaterThan(count(2));
  });

  it("reaches every dot, the stray one too, always from a dot that turned earlier", () => {
    expect(gen.every((v) => v >= 0)).toBe(true);
    expect(gen.every((v) => v <= generations)).toBe(true);
    gen.forEach((g, i) => {
      if (i === 0) return expect(parent[i]).toBe(-1);
      expect(gen[parent[i]]).toBeLessThan(g);
    });
  });

  it("draws short lines to close dots", () => {
    const long = points.filter((p, i) => i > 0 && Math.hypot(p.x - points[parent[i]].x, p.y - points[parent[i]].y) > 30);
    expect(long).toEqual([{ x: 900, y: 60 }]);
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

  it("keeps the open menu still: no walking scene along its bottom", () => {
    const [name, menu] = Object.entries(NAV_MENUS)[0];
    const html = renderToStaticMarkup(createElement(MenuPanel, { name, menu, onPick: () => {} }));
    expect(html).not.toContain("<canvas");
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
  });

  it("starts on the list of sections and Pricing away from any section page", () => {
    const html = renderToStaticMarkup(createElement(PhoneMenu, { currentPath: "/", signedIn: false, onClose: () => {} }));
    for (const name of Object.keys(NAV_MENUS)) expect(html).toContain(`>${name}</span>`);
    expect(html).toContain('href="/pricing"');
    expect(html).not.toContain(`href="${NAV_MENUS.Product.links[0][2]}"`);
  });

  it("offers the dashboard and sign out instead of sign in and start free when signed in", () => {
    const html = renderToStaticMarkup(createElement(PhoneMenu, { currentPath: "/", signedIn: true, dashboardHref: "https://eu.cloud.uncoil.dev/dashboard", onClose: () => {} }));
    expect(html).toContain('href="https://eu.cloud.uncoil.dev/dashboard"');
    expect(html).toContain(">Sign out</button>");
    expect(html).not.toContain("Start free");
    expect(html).not.toContain("next=/sign-in");
  });
});

describe("main landmark and skip link", () => {
  it("points the skip link at the one main element, which can take focus", () => {
    const link = renderToStaticMarkup(createElement(SkipLink));
    const main = renderToStaticMarkup(createElement(MainLandmark, null, createElement("p", null, "Body")));
    expect(link).toContain('href="#main-content"');
    expect(main).toMatch(/^<main id="main-content" tabindex="-1"/);
    expect(main.match(/<main/g)).toHaveLength(1);
  });
});

describe("bar pinned under the navbar", () => {
  it("rides the navbar's bottom edge while it slides, then stops at the top of the window", () => {
    expect(underNav(0)).toBe(64);
    expect(underNav(-30)).toBe(34);
    expect(underNav(-64)).toBe(0);
    expect(underNav(-90)).toBe(0);
  });
});
