import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { productFeatureSlugs } from "@/lib/product-features";
import robots from "./robots";
import sitemap from "./(frontend)/sitemap";
import { listedPosts } from "@/lib/blog-listing";
import { getPublishedPosts } from "@/lib/markdoc-blog";
import nextConfig from "../../next.config";
import { useCases } from "@/lib/use-cases";
import { metadata as cliLoginMetadata } from "./(frontend)/cli/login/layout";
import { generateMetadata as caseMetadata, generateStaticParams as caseParams } from "./(frontend)/use-cases/[slug]/page";
import { generateMetadata as shareMetadata } from "./(frontend)/share/[token]/page";

vi.mock("@/components/marketing/use-case/use-case-page", () => ({ UseCasePage: () => null }));

const BASE = "https://www.uncoil.dev";

function disallowed(): string[] {
  const rules = robots().rules;
  const star = (Array.isArray(rules) ? rules : [rules]).find((r) => r.userAgent === "*");
  const d = star?.disallow ?? [];
  return Array.isArray(d) ? d : [d];
}

describe("utility routes outside robots.txt", () => {
  it("serve noindex so crawlers can read the tag", async () => {
    expect(cliLoginMetadata.robots).toMatchObject({ index: false });
    const share = await shareMetadata({ params: Promise.resolve({ token: "missing" }) });
    expect(share.robots).toMatchObject({ index: false });
    expect(disallowed()).not.toContain("/share/");
  });
});

describe("private route groups", () => {
  const layouts = {
    "/sign-in and /sign-up": () => import("./(frontend)/(auth)/layout"),
    "/auth": () => import("./(frontend)/auth/layout"),
    "/cloud": () => import("./(frontend)/cloud/layout"),
    "/pricing/checkout": () => import("./(frontend)/pricing/checkout/layout"),
    "/admin": () => import("./(frontend)/admin/layout"),
    "/accept-invitation": () => import("./(frontend)/accept-invitation/layout"),
    "/forgot-password": () => import("./(frontend)/forgot-password/layout"),
    "/reset-password": () => import("./(frontend)/reset-password/layout"),
    "/onboarding": () => import("./(frontend)/onboarding/layout"),
    "/operations-preview": () => import("./(frontend)/operations-preview/layout"),
    "/tracing-preview": () => import("./(frontend)/tracing-preview/layout"),
    "/uncoil-preview": () => import("./(frontend)/uncoil-preview/layout"),
  };

  it.each(Object.entries(layouts))("serve noindex on %s", async (_route, load) => {
    const { metadata } = await load();
    expect(metadata.robots).toMatchObject({ index: false });
  });

  it("keeps their paths out of the sitemap", async () => {
    const paths = (await sitemap()).map((e) => e.url.replace(BASE, ""));
    const prefixes = ["/sign-in", "/sign-up", "/auth", "/cloud", "/pricing/checkout", "/admin", "/accept-invitation", "/forgot-password", "/reset-password", "/dashboard", "/onboarding", "/demo", "/share", "/cli", "/classic", "/refer", "/alternative", "/library", "/operations-preview", "/tracing-preview", "/uncoil-preview"];
    expect(paths.filter((p) => prefixes.some((x) => p === x || p.startsWith(`${x}/`)))).toEqual([]);
  });
});

describe("product page internal links", () => {
  it("links every product page from at least one other product page", () => {
    const source = readFileSync(join(process.cwd(), "src/app/(frontend)/product/[feature]/page.tsx"), "utf8");
    const linked = new Set([...source.matchAll(/related: \[([^\]]+)\]/g)].flatMap((m) => m[1].match(/[a-z-]+/g) ?? []));
    for (const slug of productFeatureSlugs) expect(linked, slug).toContain(slug);
  });
});

describe("sitemap crawlability", () => {
  it("lists every product page from the shared product list", async () => {
    const products = (await sitemap()).map((e) => e.url).filter((url) => url.startsWith(`${BASE}/product/`));
    expect(products).toEqual(productFeatureSlugs.map((slug) => `${BASE}/product/${slug}`));
  });

  it("lists only unique URLs that robots.txt allows and that do not redirect", async () => {
    const entries = await sitemap();
    const paths = entries.map((e) => e.url.replace(BASE, "") || "/");
    expect(new Set(paths).size).toBe(paths.length);

    const blocked = paths.filter((p) => disallowed().some((d) => p.startsWith(d)));
    expect(blocked).toEqual([]);

    const redirects = (await nextConfig.redirects?.()) ?? [];
    const redirected = new Set(redirects.filter((r) => !/[:(*]/.test(r.source)).map((r) => r.source));
    expect(paths.filter((p) => redirected.has(p))).toEqual([]);

    expect(entries.every((e) => e.url.startsWith(`${BASE}/`) || e.url === BASE)).toBe(true);
  });

  it("lists no blog post whose own address redirects to another page", async () => {
    const listed = listedPosts(await getPublishedPosts()).map((post) => `/blog/${post.slug}`);
    expect(listed.length).toBeGreaterThan(0);
    const redirects = (await nextConfig.redirects?.()) ?? [];
    const redirected = new Set(redirects.filter((r) => !/[:(*]/.test(r.source)).map((r) => r.source));
    expect(listed.filter((p) => redirected.has(p))).toEqual([]);
  });

  it("leaves the template use-case pages out and marks them noindex, follow", async () => {
    const pages = (await sitemap()).map((e) => e.url).filter((url) => url.startsWith(`${BASE}/use-cases/`));
    expect(pages).toEqual([]);
    for (const slug of Object.keys(useCases)) {
      const meta = await caseMetadata({ params: Promise.resolve({ slug }) });
      expect(meta.robots, slug).toEqual({ index: false, follow: true });
    }
  });
});

describe("use-case page metadata", () => {
  it("gives every served slug a unique title and its own canonical and share URL", async () => {
    const params = caseParams();
    expect(params.map((p) => p.slug)).toEqual(Object.keys(useCases));
    const titles: string[] = [];
    for (const { slug } of params) {
      const meta = await caseMetadata({ params: Promise.resolve({ slug }) });
      expect(meta.alternates?.canonical).toBe(`/use-cases/${slug}`);
      expect(meta.openGraph).toMatchObject({ url: `/use-cases/${slug}` });
      expect(meta.description).toBeTruthy();
      const title = meta.title as string | { absolute: string };
      titles.push(typeof title === "string" ? title : title.absolute);
    }
    expect(new Set(titles).size).toBe(titles.length);
    expect(await caseMetadata({ params: Promise.resolve({ slug: "missing" }) })).toEqual({});
  });
});

describe("sitemap docs dates", () => {
  it("dates a doc by its lastUpdated value", async () => {
    const cwd = process.cwd();
    const workspace = mkdtempSync(join(tmpdir(), "uncoil-sitemap-docs-"));
    try {
      mkdirSync(join(workspace, "content", "docs"), { recursive: true });
      writeFileSync(join(workspace, "content", "docs", "dated.mdoc"), "---\nslug: dated\ntitle: Dated\ndescription: A dated page.\nsection: Start\nlastUpdated: \"2026-11-20\"\n---\n\nBody.\n");
      process.chdir(workspace);
      vi.resetModules();
      const { default: freshSitemap } = await import("./(frontend)/sitemap");
      const entry = (await freshSitemap()).find((e) => e.url === `${BASE}/docs/dated`);
      expect(entry?.lastModified).toEqual(new Date("2026-11-20T00:00:00.000Z"));
    } finally {
      process.chdir(cwd);
      rmSync(workspace, { recursive: true, force: true });
      vi.resetModules();
    }
  });

  it("dates the docs index by its most recently updated page", async () => {
    const cwd = process.cwd();
    const workspace = mkdtempSync(join(tmpdir(), "uncoil-sitemap-docs-"));
    try {
      mkdirSync(join(workspace, "content", "docs"), { recursive: true });
      const page = (slug: string, date: string) => `---\nslug: ${slug}\ntitle: ${slug}\ndescription: A ${slug} page.\nsection: Start\nlastUpdated: "${date}"\n---\n\nBody.\n`;
      writeFileSync(join(workspace, "content", "docs", "older.mdoc"), page("older", "2026-11-12"));
      writeFileSync(join(workspace, "content", "docs", "newer.mdoc"), page("newer", "2026-11-28"));
      process.chdir(workspace);
      vi.resetModules();
      const { default: freshSitemap } = await import("./(frontend)/sitemap");
      const entry = (await freshSitemap()).find((e) => e.url === `${BASE}/docs`);
      expect(entry?.lastModified).toEqual(new Date("2026-11-28T00:00:00.000Z"));
    } finally {
      process.chdir(cwd);
      rmSync(workspace, { recursive: true, force: true });
      vi.resetModules();
    }
  });
});
