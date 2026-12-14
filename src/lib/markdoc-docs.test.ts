import assert from "node:assert/strict";
import test from "node:test";

import { parseDocSource, getDoc, getDocBySegments, getDocs, getDocsMarkdownIndex, getPublicDocs, getAdjacentDocs, getSidebarDocs } from"./markdoc-docs.ts";
import { getAllPosts } from "./markdoc-blog.ts";

test("public docs load from their dedicated Markdoc repository", () => {
  const docs = getDocs();
  assert.ok(docs.length >= 9);
  assert.equal(getDoc("quickstart")?.title, "Start with your first trace");
  assert.equal(getDoc("missing"), null);
  assert.ok(docs.every((doc) => !getAllPosts().some((post) => post.slug === doc.slug)));
  assert.ok(getPublicDocs().every((doc) => !doc.noindex));
  assert.ok(getDocsMarkdownIndex().includes("/docs/quickstart.md"));
});

test("doc lookup by URL segments only matches single-segment paths", () => {
  assert.equal(getDocBySegments(["quickstart"])?.slug, "quickstart");
  assert.equal(getDocBySegments(["quickstart", "extra"]), null);
  assert.equal(getDocBySegments([]), null);
  assert.equal(getDocBySegments(undefined), null);
});

test("a doc without a frontmatter description gets one from its first paragraph", () => {
  const source = (front: string) => `---\nslug: demo\ntitle: Demo\nsection: Guides\n${front}---\n## Intro\n\nSend your **first** trace with the [SDK](/docs/sdk).\n\n\`\`\`ts\ninit();\n\`\`\`\n`;
  assert.equal(parseDocSource("demo.mdoc", source("")).description, "Send your first trace with the SDK.");
  assert.equal(parseDocSource("demo.mdoc", source("description: Set by hand\n")).description, "Set by hand");
  assert.throws(() => parseDocSource("demo.mdoc", "---\nslug: demo\ntitle: Demo\nsection: Guides\n---\n## Only a heading\n"), /missing description/);
  const long = parseDocSource("demo.mdoc", source("").replace("Send your", "word ".repeat(60) + "Send your"));
  assert.ok(long.description.length <= 158 && long.description.endsWith("..."));
});

test("previous and next links skip noindex docs", () => {
  const docs = [
    { slug: "a", noindex: false },
    { slug: "hidden", noindex: true },
    { slug: "b", noindex: false },
    { slug: "c", noindex: false },
  ];
  assert.deepEqual(getAdjacentDocs(docs, "a"), { previous: null, next: docs[2] });
  assert.deepEqual(getAdjacentDocs(docs, "c"), { previous: docs[2], next: null });
  assert.deepEqual(getAdjacentDocs(docs, "hidden"), { previous: docs[0], next: docs[2] });
  assert.deepEqual(getAdjacentDocs(docs, "missing"), { previous: null, next: null });
});

test("the sidebar leaves out noindex guides unless the reader is on one", () => {
  const docs = [
    { slug: "a", noindex: false },
    { slug: "hidden", noindex: true },
    { slug: "c", noindex: false },
  ];
  assert.deepEqual(getSidebarDocs(docs, "a").map((d) => d.slug), ["a", "c"]);
  assert.deepEqual(getSidebarDocs(docs, "hidden").map((d) => d.slug), ["a", "hidden", "c"]);
});

test("docs keep each sidebar section together so previous and next follow the sidebar", () => {
  const sections = getDocs().map((doc) => doc.section).filter((section, i, all) => section !== all[i - 1]);
  assert.equal(new Set(sections).size, sections.length, `a section is split in reading order: ${sections.join(" > ")}`);
  assert.equal(getAdjacentDocs(getDocs(), "quickstart").next?.section, "Start here");
});
