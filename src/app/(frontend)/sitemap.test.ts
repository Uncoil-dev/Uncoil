import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { comparisons } from "@/lib/seo-pages";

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

  it("lists the how-we-work page", async () => {
    workspace = mkdtempSync(join(tmpdir(), "uncoil-sitemap-"));
    mkdirSync(join(workspace, "content", "docs"), { recursive: true });
    process.chdir(workspace);
    vi.resetModules();

    const { default: sitemap } = await import("./sitemap");
    const urls = (await sitemap()).map((entry) => entry.url);

    expect(urls).toContain("https://www.uncoil.dev/how-we-work");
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
});
