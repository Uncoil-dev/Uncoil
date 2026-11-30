import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const LLMS_PATH = new URL("../public/llms.txt", import.meta.url);
const DOCS_DIR = new URL("../content/docs/", import.meta.url);
const CANONICAL_ORIGIN = "https://www.uncoil.dev";

test("llms.txt is concise, canonical, and points to core public resources", async () => {
  const source = await readFile(LLMS_PATH, "utf8");
  const links = [...source.matchAll(/\[[^\]]+\]\((https?:\/\/[^)]+)\)/g)].map((match) => match[1]);

  assert.match(source, /^# Uncoil\r?\n\r?\n> \S/m);
  // One link per public docs and integration page, mostly full canonical URLs, fits in about 13 KB.
  assert.ok(source.length < 13_000, "llms.txt should remain a curated index, not a content dump");
  assert.ok(links.length > 0, "llms.txt should contain resource links");
  assert.equal(new Set(links).size, links.length, "llms.txt should not contain duplicate links");

  for (const link of links) {
    assert.ok(link.startsWith(`${CANONICAL_ORIGIN}/`), `non-canonical URL: ${link}`);
  }

  for (const path of ["/docs", "/blog", "/pricing", "/security", "/status"]) {
    assert.ok(links.includes(`${CANONICAL_ORIGIN}${path}`), `missing core resource: ${path}`);
  }
});

test("llms.txt docs links point at existing docs pages", async () => {
  const source = await readFile(LLMS_PATH, "utf8");
  const files = (await readdir(DOCS_DIR)).filter((file) => file.endsWith(".mdoc"));
  const slugs = new Set();
  for (const file of files) {
    const frontmatter = (await readFile(new URL(file, DOCS_DIR), "utf8")).split(/^---\s*$/m)[1] ?? "";
    const slug = frontmatter.match(/^slug:\s*["']?([^"'\r\n]+?)["']?\s*$/m)?.[1];
    if (slug) slugs.add(slug);
  }
  assert.ok(slugs.size > 0, "content/docs has no docs; run git submodule update --init");

  const docLinks = [...source.matchAll(/\]\(https:\/\/www\.uncoil\.dev\/docs\/([^)#?]+)/g)].map((match) => match[1]);
  assert.ok(docLinks.length > 0, "llms.txt should link individual docs pages");
  for (const slug of docLinks) assert.ok(slugs.has(slug), `llms.txt links a missing doc: /docs/${slug}`);
});

test("llms.txt lists the start-here setup docs", async () => {
  const source = await readFile(LLMS_PATH, "utf8");
  for (const slug of ["quickstart", "cli", "data-regions"]) {
    assert.ok(source.includes(`(${CANONICAL_ORIGIN}/docs/${slug})`), `llms.txt should list /docs/${slug}`);
  }
});

test("llms.txt lists the observe, evaluate, plans and plugin docs", async () => {
  const source = await readFile(LLMS_PATH, "utf8");
  const slugs = [
    "alerts", "costs", "tool-calls", "tags-and-metadata", "redaction", "export",
    "datasets", "prompts", "playground", "release-gates", "annotation-queues", "resilience-testing",
    "plans-and-limits", "switching", "health-report", "coding-agent-plugins",
  ];
  for (const slug of slugs) {
    assert.ok(source.includes(`(${CANONICAL_ORIGIN}/docs/${slug})`), `llms.txt should list /docs/${slug}`);
  }
});

test("llms.txt says every docs page has a Markdown copy", async () => {
  const source = await readFile(LLMS_PATH, "utf8");
  assert.ok(source.includes(`${CANONICAL_ORIGIN}/docs/<slug>.md`), "llms.txt should describe the /docs/<slug>.md Markdown copies");
});

test("llms.txt lists every /product/<feature> page", async () => {
  const source = await readFile(LLMS_PATH, "utf8");
  const registry = await readFile(new URL("../src/lib/product-features.ts", import.meta.url), "utf8");
  const list = registry.match(/productFeatureSlugs\s*=\s*\[([^\]]+)\]/)?.[1] ?? "";
  const slugs = [...list.matchAll(/"([a-z0-9-]+)"/g)].map((match) => match[1]);
  assert.ok(slugs.length > 0, "could not read productFeatureSlugs");
  for (const slug of slugs) {
    assert.ok(source.includes(`(${CANONICAL_ORIGIN}/product/${slug})`), `llms.txt should list /product/${slug}`);
  }
});

test("llms.txt links every use case page and only real ones", async () => {
  const { useCases } = await import("../src/lib/use-cases.ts");
  const source = await readFile(LLMS_PATH, "utf8");
  const linked = [...source.matchAll(/\]\(https:\/\/www\.uncoil\.dev\/use-cases\/([^)#?]+)\)/g)].map((match) => match[1]);
  for (const slug of linked) assert.ok(slug in useCases, `llms.txt links a missing use case: /use-cases/${slug}`);
  for (const slug of Object.keys(useCases)) assert.ok(linked.includes(slug), `llms.txt should list /use-cases/${slug}`);
});

test("llms.txt only describes integration statuses the integrations page shows", async () => {
  const source = await readFile(LLMS_PATH, "utf8");
  const page = await readFile(new URL("../src/app/(frontend)/integrations/page.tsx", import.meta.url), "utf8");
  const line = source.split("\n").find((entry) => entry.includes(`(${CANONICAL_ORIGIN}/integrations)`));
  assert.ok(line, "llms.txt should link the integrations directory");
  const shown = new Set([...page.matchAll(/badge: "([^"]+)"/g)].map((match) => match[1].toLowerCase()));
  for (const status of ["planned", "beta", "coming soon"]) {
    if (line.toLowerCase().includes(status)) assert.ok(shown.has(status), `llms.txt mentions "${status}" integrations but the page shows no such badge`);
  }
});
