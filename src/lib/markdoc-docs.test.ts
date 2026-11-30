import assert from "node:assert/strict";
import test from "node:test";

import { parseDocSource, getDoc, getDocBySegments, getDocs, getDocsMarkdownIndex, getPublicDocs } from "./markdoc-docs.ts";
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
