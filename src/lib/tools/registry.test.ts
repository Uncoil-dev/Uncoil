import assert from "node:assert/strict";
import test from "node:test";
import { getTool, relatedTools, toolPath, tools } from "./registry.ts";
import { fitDescription, fitTitleText } from "../seo.ts";
import { readdirSync, readFileSync } from "node:fs";
import { VENDOR_PRICES_AS_OF } from "./observability-bill.ts";
import { getModel, models, PRICES_CHECKED_LABEL, providers } from "./models.ts";

const groups = ["Debug", "Cost", "Build", "Live"];

test("tool slugs are unique, URL-safe and non-empty", () => {
  assert.ok(tools.length > 0);
  const slugs = tools.map((t) => t.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const slug of slugs) assert.match(slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
});

test("every tool has required fields filled in", () => {
  for (const t of tools) {
    for (const key of ["slug", "name", "title", "description", "blurb", "trackLine"] as const) {
      assert.ok(t[key].trim().length > 0, `${t.slug}.${key} is empty`);
    }
    assert.ok(groups.includes(t.group), `${t.slug} has unknown group ${t.group}`);
  }
});

test("every tool's search title or description names Uncoil", () => {
  for (const t of tools) {
    const snippet = `${fitTitleText(t.title)} ${fitDescription(t.description)}`;
    assert.match(snippet, /Uncoil/, `${t.slug} never says Uncoil in its title or description`);
  }
});

test("getTool returns a known tool and throws for an unknown one", () => {
  for (const t of tools) assert.equal(getTool(t.slug), t);
  assert.throws(() => getTool("no-such-tool"), /Unknown tool: no-such-tool/);
});

test("toolPath builds the public path", () => {
  assert.equal(toolPath("abc"), "/tools/abc");
  assert.equal(toolPath(tools[0].slug), `/tools/${tools[0].slug}`);
});

test("model ids are unique and required fields are present", () => {
  assert.ok(models.length > 0);
  assert.equal(new Set(models.map((m) => m.id)).size, models.length);
  for (const m of models) {
    assert.ok(m.id.trim().length > 0);
    assert.ok(m.name.trim().length > 0, `${m.id} name`);
    assert.ok(providers.includes(m.provider), `${m.id} provider`);
    assert.ok(m.family.trim().length > 0, `${m.id} family`);
  }
});

test("getModel finds a model by id and returns undefined otherwise", () => {
  for (const m of models) assert.equal(getModel(m.id), m);
  assert.equal(getModel("no-such-model"), undefined);
  assert.equal(getModel(""), undefined);
});

test("tool descriptions and page copy take the price-check date from the shared constant", () => {
  const datePattern = /\b\d{1,2} (?:January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\b/g;
  const pagesDir = new URL("../../app/(frontend)/tools/", import.meta.url);
  for (const entry of readdirSync(pagesDir, { withFileTypes: true }).filter((e) => e.isDirectory())) {
    const source = readFileSync(new URL(`${entry.name}/page.tsx`, pagesDir), "utf8");
    assert.equal(source.match(datePattern), null, `${entry.name}/page.tsx hard-codes a date; use PRICES_CHECKED_LABEL`);
  }
  for (const t of tools) {
    for (const date of t.description.match(datePattern) ?? []) {
      assert.ok([PRICES_CHECKED_LABEL, VENDOR_PRICES_AS_OF].includes(date), `${t.slug} description has a date other than a price-check constant`);
    }
  }
});

test("each tool links to four other tools and every large group shares links across all its members", () => {
  const incoming = new Set<string>();
  for (const tool of tools) {
    const links = relatedTools(tool);
    const slugs = new Set(links.map((item) => item.slug));
    assert.equal(slugs.size, 4);
    assert.ok(!slugs.has(tool.slug));
    for (const item of links) incoming.add(item.slug);
  }
  for (const tool of tools) {
    if (tools.filter((item) => item.group === tool.group).length >= 5) {
      assert.ok(incoming.has(tool.slug), tool.slug);
    }
  }
});
