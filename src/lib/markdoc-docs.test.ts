import assert from "node:assert/strict";
import test from "node:test";

import { getDoc, getDocBySegments, getDocs, getDocsMarkdownIndex, getPublicDocs } from "./markdoc-docs.ts";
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
