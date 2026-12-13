import assert from "node:assert/strict";
import test from "node:test";
import { findCopiedParagraphs, publishedPosts } from "./blog-copied-paragraphs.mjs";

const shared = "Before launch, confirm that the workflow has a named owner, a clear contract, policy enforcement, safe side effects, representative tests, useful traces, and a recovery path for every failure.";

test("a paragraph pasted into two posts is caught even with the topic name swapped", () => {
  const found = findCopiedParagraphs([
    { slug: "tracing", body: `## Tracing\n\n${shared} This applies to tracing.` },
    { slug: "evals", body: `## Evals\n\n${shared} This applies to evaluation.` },
  ]);
  assert.deepEqual(found.map((f) => `${f.slug}>${f.other}`).sort(), ["evals>tracing", "tracing>evals"]);
});

test("posts that share a few words or a code block are not flagged", () => {
  const code = "```\nconst span = tracer.startSpan('model_call', { attributes: { model: 'main-model', tokens: 2140, status: 'ok' } });\n```";
  const found = findCopiedParagraphs([
    { slug: "a", body: `A trace connects the request to each model call and tool call so you can see where a run went wrong.\n\n${code}` },
    { slug: "b", body: `Token budgets cap what one request may spend, and the trace shows which call used most of the budget.\n\n${code}` },
  ]);
  assert.deepEqual(found, []);
});

test("published posts each say things in their own words", () => {
  const found = findCopiedParagraphs(publishedPosts());
  assert.deepEqual(found.map((f) => `${f.slug} repeats ${f.other}: ${f.start}`), []);
});
