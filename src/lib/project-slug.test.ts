import assert from "node:assert/strict";
import test from "node:test";
import { projectSlugBase } from "./project-slug.ts";

test("names become lowercase hyphenated slugs", () => {
  assert.equal(projectSlugBase("  My First Agent!  "), "my-first-agent");
});

test("a name with no latin letters or digits falls back to project", () => {
  assert.equal(projectSlugBase("日本語"), "project");
});

test("cutting a long name never leaves a trailing hyphen before the suffix", () => {
  const name = `${"a".repeat(47)} bcd`;
  const slug = projectSlugBase(name);
  assert.equal(slug, "a".repeat(47));
  assert.ok(!`${slug}-abc123`.includes("--"));
});
