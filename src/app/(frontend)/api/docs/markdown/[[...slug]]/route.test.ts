import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

import nextConfig from "../../../../../../../next.config";
import { GET } from "./route";

const { match, compile } = createRequire(import.meta.url)("next/dist/compiled/path-to-regexp") as {
  match: (source: string) => (path: string) => false | { params: Record<string, string> };
  compile: (source: string) => (params: Record<string, string>) => string;
};

async function rewrite(path: string) {
  for (const rule of (await nextConfig.rewrites?.()) as { source: string; destination: string }[]) {
    const hit = match(rule.source)(path);
    if (hit) return compile(rule.destination)(hit.params);
  }
  return null;
}

async function fetchMarkdown(path: string) {
  const target = await rewrite(path);
  if (!target) return null;
  const slug = target.replace("/api/docs/markdown", "").split("/").filter(Boolean);
  return GET(new Request(`http://localhost${target}`), { params: Promise.resolve({ slug: slug.length ? slug : undefined }) });
}

describe("docs as plain Markdown", () => {
  it("serves a page at /docs/<slug>.md", async () => {
    const response = await fetchMarkdown("/docs/quickstart.md");
    expect(response?.status).toBe(200);
    expect(response?.headers.get("content-type")).toContain("text/markdown");
    expect(await response?.text()).toContain("# Start with your first trace");
  });

  it("serves the index at /docs.md with links that resolve the same way", async () => {
    const response = await fetchMarkdown("/docs.md");
    const text = (await response?.text()) ?? "";
    expect(text).toContain("# Uncoil Documentation");
    const link = text.match(/\]\(https:\/\/[^/]+(\/docs\/[a-z0-9-]+\.md)\)/)?.[1];
    expect(link).toBeTruthy();
    expect((await fetchMarkdown(link!))?.status).toBe(200);
  });

  it("answers 404 for a page that does not exist and leaves normal doc URLs to the page route", async () => {
    expect((await fetchMarkdown("/docs/no-such-page.md"))?.status).toBe(404);
    expect(await rewrite("/docs/quickstart")).toBeNull();
  });
});
