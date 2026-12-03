import { existsSync, readFileSync, readdirSync } from "node:fs";
import { expect, test } from "vitest";
import { NAV_MENUS, NAV_PRICING } from "./landing/nav-links";
import { productFeatureSlugs } from "../../lib/product-features";
import { useCases } from "../../lib/use-cases";
import { isAuthRoute } from "../../lib/auth-routes";
import { comparisons, integrationPages } from "../../lib/seo-pages";

// Hrefs the public chrome links to, checked against the routes the app really serves.
const CHROME_FILES = [
  "src/components/marketing/footer.tsx",
  "src/components/marketing/chrome/links.ts",
  "src/components/marketing/landing/nav-links.ts",
  "src/components/marketing/navbar.tsx",
  "src/app/(frontend)/product/[feature]/page.tsx",
  "src/app/(frontend)/use-cases/[slug]/page.tsx",
  "src/lib/use-cases.ts",
];

const APP = "src/app/(frontend)";
const dir = (path: string) => (existsSync(path) ? readdirSync(path) : []);
const mdocSlugs = (path: string) => dir(path).filter((f) => f.endsWith(".mdoc")).map((f) => f.slice(0, -5));

/** Dynamic route segments and the slugs they serve; every other segment must be a folder with a page. */
const DYNAMIC: Record<string, readonly string[]> = {
  product: productFeatureSlugs,
  "use-cases": Object.keys(useCases),
  compare: comparisons.map((c) => c.slug),
  integrations: integrationPages.map((p) => p.slug),
  docs: mdocSlugs("content/docs"),
  blog: mdocSlugs("content/blog"),
};

function routeExists(path: string): boolean {
  const [area, slug, ...rest] = path.split("/").filter(Boolean);
  if (!area) return true;
  if (!slug) return dir(`${APP}/(auth)`).includes(area) || existsSync(`${APP}/${area}/page.tsx`);
  if (area in DYNAMIC) return rest.length === 0 && DYNAMIC[area].includes(slug);
  return existsSync(`${APP}/${area}/${slug}/page.tsx`) && rest.length === 0;
}

function internalHrefs(): { file: string; href: string }[] {
  const found: { file: string; href: string }[] = [];
  for (const file of CHROME_FILES) {
    for (const [, href] of readFileSync(file, "utf8").matchAll(/"(\/[a-z0-9][^"\s]*|\/)"/g)) found.push({ file, href });
  }
  return found;
}

test("every internal link in the navbar and footers leads to a route the app serves", () => {
  const hrefs = internalHrefs().filter(({ href }) => !/\.(png|svg|jpg|webp|ico|xml|txt)$/.test(href) && !href.startsWith("/images/") && !href.startsWith("/logos/"));
  expect(hrefs.length).toBeGreaterThan(60);
  for (const { file, href } of hrefs) {
    const path = href.split(/[?#]/)[0];
    expect(routeExists(path), `${file}: ${href} is not a route`).toBe(true);
  }
});

test("navbar menu links resolve and carry no trailing slash", () => {
  const all = [NAV_PRICING.href, ...Object.values(NAV_MENUS).flatMap((m) => [m.feature.href, ...m.links.map((l) => l[2])])];
  for (const href of all) {
    const path = href.split(/[?#]/)[0];
    if (path.startsWith("/dash") || path.startsWith("/demo")) continue;
    expect(routeExists(path), `${href} is not a route`).toBe(true);
    expect(path === "/" || !path.endsWith("/"), `${href} has a trailing slash`).toBe(true);
  }
});

test("chrome links never use a trailing slash", () => {
  for (const { file, href } of internalHrefs()) {
    const path = href.split(/[?#]/)[0];
    expect(path === "/" || !path.endsWith("/"), `${file}: ${href} has a trailing slash`).toBe(true);
  }
});

test("the terminal sign-in and auth callback pages hide the marketing chrome", () => {
  expect(isAuthRoute("/cli/login")).toBe(true);
  expect(isAuthRoute("/auth/callback")).toBe(true);
  expect(isAuthRoute("/sign-in")).toBe(true);
  expect(isAuthRoute("/pricing")).toBe(false);
});
