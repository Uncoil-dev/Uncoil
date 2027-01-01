import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LEGAL_UPDATED, formatLegalDate } from "@/lib/legal-dates";
import { answers } from "@/lib/answers";
import { productFeatureSlugs } from "@/lib/product-features";
import { comparisons, integrationPages } from "@/lib/seo-pages";

const doc = (slug: string, extra = "") =>
  `---\nslug: ${slug}\ntitle: ${slug}\ndescription: A ${slug} page.\nsection: Start\n${extra}---\n\nBody.\n`;

describe("sitemap docs entries", () => {
  const originalCwd = process.cwd();
  let workspace = "";

  afterEach(() => {
    process.chdir(originalCwd);
    if (workspace) rmSync(workspace, { recursive: true, force: true });
    vi.resetModules();
  });

  it("lists public docs and leaves out docs marked noindex", async () => {
    workspace = mkdtempSync(join(tmpdir(), "uncoil-sitemap-"));
    mkdirSync(join(workspace, "content", "docs"), { recursive: true });
    writeFileSync(join(workspace, "content", "docs", "visible.mdoc"), doc("visible"));
    writeFileSync(join(workspace, "content", "docs", "hidden.mdoc"), doc("hidden", "noindex: true\n"));
    process.chdir(workspace);
    vi.resetModules();

    const { default: sitemap } = await import("./sitemap");
    const urls = (await sitemap()).map((entry) => entry.url);

    expect(urls).toContain("https://www.uncoil.dev/docs/visible");
    expect(urls).not.toContain("https://www.uncoil.dev/docs/hidden");
  });

  it("gives a doc without its own date no lastmod instead of a guessed one", async () => {
    workspace = mkdtempSync(join(tmpdir(), "uncoil-sitemap-"));
    mkdirSync(join(workspace, "content", "docs"), { recursive: true });
    writeFileSync(join(workspace, "content", "docs", "undated.mdoc"), doc("undated"));
    process.chdir(workspace);
    vi.resetModules();

    const { default: sitemap } = await import("./sitemap");
    const entry = (await sitemap()).find((e) => e.url === "https://www.uncoil.dev/docs/undated");

    expect(entry).toBeDefined();
    expect(entry?.lastModified).toBeUndefined();
  });

  it("dates each compare page by the day its facts were last checked", async () => {
    workspace = mkdtempSync(join(tmpdir(), "uncoil-sitemap-"));
    mkdirSync(join(workspace, "content", "docs"), { recursive: true });
    process.chdir(workspace);
    vi.resetModules();

    const { default: sitemap } = await import("./sitemap");
    const entries = await sitemap();

    for (const c of comparisons) {
      const entry = entries.find((e) => e.url === `https://www.uncoil.dev/compare/${c.slug}`);
      expect(entry?.lastModified, c.slug).toEqual(new Date(`${c.lastChecked}T00:00:00.000Z`));
    }
  });

  it("dates the compare hub by its most recently checked comparison", async () => {
    workspace = mkdtempSync(join(tmpdir(), "uncoil-sitemap-"));
    mkdirSync(join(workspace, "content", "docs"), { recursive: true });
    process.chdir(workspace);
    vi.resetModules();

    const { default: sitemap } = await import("./sitemap");
    const entries = await sitemap();

    const newest = Math.max(...comparisons.map((c) => Date.parse(`${c.lastChecked}T00:00:00.000Z`)));
    const hub = entries.find((e) => e.url === "https://www.uncoil.dev/compare");
    expect(hub?.lastModified).toEqual(new Date(newest));
  });

  it("dates the blog index by the most recently changed published post", async () => {
    workspace = mkdtempSync(join(tmpdir(), "uncoil-sitemap-"));
    mkdirSync(join(workspace, "content", "docs"), { recursive: true });
    mkdirSync(join(workspace, "content", "blog"), { recursive: true });
    const post = (slug: string, dates: string) =>
      `---\ntitle: ${slug}\nslug: ${slug}\nexcerpt: Excerpt.\nauthor: Uncoil Team\n${dates}---\n\nBody.\n`;
    writeFileSync(
      join(workspace, "content", "blog", "newer.mdoc"),
      post("newer", "publishedAt: 2026-03-01T00:00:00.000Z\n"),
    );
    writeFileSync(
      join(workspace, "content", "blog", "older.mdoc"),
      post("older", "publishedAt: 2026-01-01T00:00:00.000Z\nupdatedAt: 2026-06-01T00:00:00.000Z\n"),
    );
    process.chdir(workspace);
    vi.resetModules();

    const { default: sitemap } = await import("./sitemap");
    const entry = (await sitemap()).find((e) => e.url === "https://www.uncoil.dev/blog");

    expect(entry?.lastModified).toEqual(new Date("2026-06-01T00:00:00.000Z"));
  });

  it("lists the how-we-work page", async () => {
    workspace = mkdtempSync(join(tmpdir(), "uncoil-sitemap-"));
    mkdirSync(join(workspace, "content", "docs"), { recursive: true });
    process.chdir(workspace);
    vi.resetModules();

    const { default: sitemap } = await import("./sitemap");
    const urls = (await sitemap()).map((entry) => entry.url);

    expect(urls).toContain("https://www.uncoil.dev/how-we-work");
  });

  it("dates each legal page by the day shown in its Updated label", async () => {
    workspace = mkdtempSync(join(tmpdir(), "uncoil-sitemap-"));
    mkdirSync(join(workspace, "content", "docs"), { recursive: true });
    process.chdir(workspace);
    vi.resetModules();

    const { default: sitemap } = await import("./sitemap");
    const entries = await sitemap();

    for (const [path, iso] of Object.entries(LEGAL_UPDATED)) {
      const entry = entries.find((e) => e.url === `https://www.uncoil.dev${path}`);
      expect(entry?.lastModified, path).toEqual(new Date(`${iso}T00:00:00.000Z`));
    }
    expect(formatLegalDate("2026-05-16")).toBe("16 May 2026");
  });

  it("lists each URL once, on the canonical origin, without trailing slashes", async () => {
    workspace = mkdtempSync(join(tmpdir(), "uncoil-sitemap-"));
    mkdirSync(join(workspace, "content", "docs"), { recursive: true });
    process.chdir(workspace);
    vi.resetModules();

    const { default: sitemap } = await import("./sitemap");
    const urls = (await sitemap()).map((entry) => entry.url);
    const origin = "https://www.uncoil.dev";

    for (const url of urls) {
      expect(url === origin || url.startsWith(`${origin}/`), url).toBe(true);
      expect(url.length > origin.length + 1 ? url.endsWith("/") : false, url).toBe(false);
    }
    const duplicates = urls.filter((url, i) => urls.indexOf(url) !== i);
    expect(duplicates).toEqual([]);
  });

  it("lists every llms.txt page in the sitemap and backs machine endpoints with a route", async () => {
    const origin = "https://www.uncoil.dev";
    const llms = readFileSync(join(originalCwd, "public", "llms.txt"), "utf8");
    const links = [...llms.matchAll(/\]\((https:\/\/www\.uncoil\.dev[^)]*)\)/g)].map((m) => m[1]);
    const endpointRoutes: Record<string, string> = {
      "/api/docs/mcp": "src/app/(frontend)/api/docs/mcp/route.ts",
      "/llms-full.txt": "src/app/(frontend)/llms-full.txt/route.ts",
      "/connect.md": "src/app/(frontend)/connect.md/route.ts",
      "/blog/rss.xml": "src/app/(frontend)/blog/rss.xml/route.ts",
      "/changelog/rss.xml": "src/app/(frontend)/changelog/rss.xml/route.ts",
    };

    vi.resetModules();
    const { default: sitemap } = await import("./sitemap");
    const urls = new Set((await sitemap()).map((entry) => entry.url));

    for (const link of links) {
      const path = link.slice(origin.length);
      if (path in endpointRoutes) {
        expect(existsSync(join(originalCwd, endpointRoutes[path])), link).toBe(true);
      } else {
        expect(urls.has(path === "/" ? origin : link), link).toBe(true);
      }
    }
  });

  it("lists every dynamic public route and leaves out drafts, internal posts and noindex pages", async () => {
    workspace = mkdtempSync(join(tmpdir(), "uncoil-sitemap-"));
    mkdirSync(join(workspace, "content", "docs"), { recursive: true });
    mkdirSync(join(workspace, "content", "blog"), { recursive: true });
    const post = (slug: string, draft: boolean) =>
      `---\ntitle: ${slug}\nslug: ${slug}\nexcerpt: About ${slug}.\npublishedAt: 2026-01-01T00:00:00.000Z\nauthor: Uncoil Team\ndraft: ${draft}\n---\n\nBody.\n`;
    writeFileSync(join(workspace, "content", "blog", "live-post.mdoc"), post("live-post", false));
    writeFileSync(join(workspace, "content", "blog", "draft-post.mdoc"), post("draft-post", true));
    writeFileSync(join(workspace, "content", "blog", "how-to-write-uncoil-blog-posts.mdoc"), post("how-to-write-uncoil-blog-posts", false));
    process.chdir(workspace);
    vi.resetModules();

    const { default: sitemap } = await import("./sitemap");
    const urls = new Set((await sitemap()).map((entry) => entry.url));
    const origin = "https://www.uncoil.dev";
    const expected = [
      ...productFeatureSlugs.map((s) => `/product/${s}`),
      ...integrationPages.filter((p) => p.troubleshooting?.length).map((p) => `/integrations/${p.slug}`),
      ...answers.map((a) => `/answers/${a.slug}`),
      ...comparisons.map((c) => `/compare/${c.slug}`),
      "/blog/live-post",
      "/changelog",
      "/docs",
    ];
    for (const path of expected) expect(urls.has(origin + path), path).toBe(true);

    // Setup pages without their own error fixes are thin templates, so they stay out of search until they get them.
    const thinIntegrations = integrationPages.filter((p) => !p.troubleshooting?.length).map((p) => `/integrations/${p.slug}`);
    expect(thinIntegrations.length).toBeGreaterThan(0);
    for (const path of [...thinIntegrations, "/use-cases/support", "/glossary", "/classic", "/alternative", "/library", "/refer", "/blog/draft-post", "/blog/how-to-write-uncoil-blog-posts"]) {
      expect(urls.has(origin + path), path).toBe(false);
    }
  });

  it("dates answers by their updated field and gives undated ones no date", async () => {
    workspace = mkdtempSync(join(tmpdir(), "uncoil-sitemap-"));
    mkdirSync(join(workspace, "content", "docs"), { recursive: true });
    process.chdir(workspace);
    vi.resetModules();
    const base = { question: "q", title: "t", answer: "a", points: [], link: { href: "/", label: "l" }, related: [] };
    vi.doMock("@/lib/answers", () => ({
      answers: [
        { ...base, slug: "dated", updated: "2026-11-27" },
        { ...base, slug: "undated" },
      ],
    }));

    const { default: sitemap } = await import("./sitemap");
    const entries = await sitemap();
    const dated = entries.find((e) => e.url.endsWith("/answers/dated"));
    const undated = entries.find((e) => e.url.endsWith("/answers/undated"));

    vi.doUnmock("@/lib/answers");
    expect(dated?.lastModified).toEqual(new Date("2026-11-27T00:00:00.000Z"));
    expect(undated).toBeDefined();
    expect(undated?.lastModified).toBeUndefined();
  });
});
