import assert from "node:assert/strict";
import test from "node:test";

import { getAdjacentDocs, getDoc, getDocBySegments, getDocs, getDocsMarkdownIndex, getPublicDocs } from "./markdoc-docs.ts";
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
