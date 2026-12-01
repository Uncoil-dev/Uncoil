import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getUseCase, useCases } from "./use-cases.ts";

const entries = Object.entries(useCases);

test("every use case slug is a lowercase URL segment", () => {
  assert.ok(entries.length > 0);
  for (const [slug] of entries) assert.match(slug, /^[a-z]+(-[a-z]+)*$/, `bad slug: ${slug}`);
});

test("every use case has the text and lists its page renders", () => {
  for (const [slug, page] of entries) {
    for (const field of ["title", "statement", "description", "failure"] as const) {
      assert.ok(page[field].trim().length > 0, `${slug} has an empty ${field}`);
    }
    assert.ok(page.signals.length > 0, `${slug} has no signals`);
    assert.ok(page.scene.length > 0, `${slug} has no scene steps`);
    for (const item of [...page.signals, ...page.scene]) assert.ok(item.trim().length > 0, `${slug} has an empty list item`);
  }
});

test("use case titles are unique, so page titles and metadata do not collide", () => {
  const titles = entries.map(([, page]) => page.title);
  assert.equal(new Set(titles).size, titles.length);
});

test("every use case link in the site menu points to a page that exists", () => {
  const menu = readFileSync(new URL("../components/marketing/landing/nav-links.ts", import.meta.url), "utf8");
  const linked = [...menu.matchAll(/"\/use-cases\/([^"]+)"/g)].map((match) => match[1]!);
  // The menu lists its use case links as double-quoted literals; fail loudly if that changes so this check never passes on zero links.
  assert.ok(linked.length > 0, "no use case links found in the site menu");
  for (const slug of linked) assert.ok(slug in useCases, `site menu links to missing use case: ${slug}`);
});

test("getUseCase returns undefined for slugs that are not use cases, including inherited object keys", () => {
  assert.equal(getUseCase("research"), useCases.research);
  for (const slug of ["constructor", "toString", "__proto__", "hasOwnProperty", "missing"]) assert.equal(getUseCase(slug), undefined, slug);
});

test("the use case page emits one breadcrumb trail ending at the use case title", () => {
  const page = readFileSync(new URL("../app/(frontend)/use-cases/[slug]/page.tsx", import.meta.url), "utf8");
  assert.equal(page.match(/breadcrumbJsonLd\(/g)?.length, 1);
  assert.match(page, /name: page\.title, path: `\/use-cases\/\$\{slug\}`/);
  assert.match(page, /application\/ld\+json/);
});

test("every use case sends readers to a docs page that exists", async () => {
  const { useCaseDocs, docsHrefForUseCase } = await import("./use-case-docs.ts");
  const { existsSync } = await import("node:fs");
  assert.deepEqual(Object.keys(useCaseDocs).sort(), Object.keys(useCases).sort());
  for (const [slug, doc] of Object.entries(useCaseDocs)) {
    assert.ok(existsSync(new URL(`../../content/docs/${doc}.mdoc`, import.meta.url)), `${slug} links to missing docs page: ${doc}`);
    assert.equal(docsHrefForUseCase(slug), `/docs/${doc}`);
  }
  assert.equal(docsHrefForUseCase("unknown"), "/docs");
});

test("use case descriptions already fit the 110 to 160 character search snippet range", () => {
  for (const [slug, page] of entries) {
    assert.ok(page.description.length >= 110 && page.description.length <= 160, `${slug} description is ${page.description.length} characters`);
    assert.match(page.description, /[.!?]$/, `${slug} description should end as a sentence`);
  }
});
