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
  it("dates the glossary and integrations hubs by their newest child page, else the baseline", async () => {
    workspace = mkdtempSync(join(tmpdir(), "uncoil-sitemap-"));
    mkdirSync(join(workspace, "content", "docs"), { recursive: true });
    process.chdir(workspace);
    const hubDate = async (path: string) => {
      const { default: sitemap } = await import("./sitemap");
      return (await sitemap()).find((e) => e.url === `https://www.uncoil.dev${path}`)?.lastModified;
    };

    vi.resetModules();
    const baseline = await hubDate("/glossary");
    expect(baseline).toEqual(new Date("2026-10-25T00:00:00.000Z"));

    vi.resetModules();
    const glossary = await vi.importActual<typeof import("@/lib/glossary")>("@/lib/glossary");
    const seo = await vi.importActual<typeof import("@/lib/seo-pages")>("@/lib/seo-pages");
    vi.doMock("@/lib/glossary", () => ({
      ...glossary,
      glossaryTerms: glossary.glossaryTerms.map((t, i) => ({ ...t, lastUpdated: i === 0 ? "2026-11-20" : i === 1 ? "2026-11-29" : undefined })),
    }));
    vi.doMock("@/lib/seo-pages", () => ({
      ...seo,
      integrationPages: seo.integrationPages.map((p, i) => ({ ...p, lastUpdated: i === 0 ? "2026-11-22" : undefined })),
    }));

    expect(await hubDate("/glossary")).toEqual(new Date("2026-11-29T00:00:00.000Z"));
    expect(await hubDate("/integrations")).toEqual(new Date("2026-11-22T00:00:00.000Z"));
    vi.doUnmock("@/lib/glossary");
    vi.doUnmock("@/lib/seo-pages");
  });
});
