import { describe, expect, it } from "vitest";
import { glossaryTerms, glossaryTermMetadata } from "./glossary";

describe("glossaryTerms", () => {
  it("is non-empty and includes core and merged group terms", () => {
    expect(glossaryTerms.length).toBeGreaterThan(20);
    const slugs = glossaryTerms.map((t) => t.slug);
    expect(slugs).toContain("trace-viewer");
    expect(slugs).toContain("span");
  });

  it("lists red teaming in the safety group, linked to related safety terms", () => {
    const term = glossaryTerms.find((t) => t.slug === "red-teaming");
    expect(term?.group).toBe(glossaryTerms.find((t) => t.slug === "jailbreak")?.group);
    expect(term?.related).toEqual(
      expect.arrayContaining(["jailbreak", "prompt-injection", "evals", "guardrails"]),
    );
  });

  it("has unique, url-safe slugs", () => {
    const slugs = glossaryTerms.map((t) => t.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  });

  it("has non-empty required text fields", () => {
    for (const t of glossaryTerms) {
      expect(t.term.trim(), t.slug).not.toBe("");
      expect(t.definition.trim(), t.slug).not.toBe("");
      expect(t.expansion.trim(), t.slug).not.toBe("");
    }
  });

  it("only relates to existing terms, never to itself or twice", () => {
    const slugs = new Set(glossaryTerms.map((t) => t.slug));
    for (const t of glossaryTerms) {
      expect(new Set(t.related).size, t.slug).toBe(t.related.length);
      for (const r of t.related) {
        expect(slugs.has(r), `${t.slug} -> ${r}`).toBe(true);
        expect(r, t.slug).not.toBe(t.slug);
      }
    }
  });

  it("uses internal absolute links with labels", () => {
    for (const t of glossaryTerms) {
      if (!t.link) continue;
      expect(t.link.href, t.slug).toMatch(/^\//);
      expect(t.link.label.trim(), t.slug).not.toBe("");
    }
  });

  it("trims long term meta descriptions at a word boundary, never mid-word", () => {
    const long = glossaryTerms.filter((t) => t.definition.length > 160);
    expect(long.length).toBeGreaterThan(0);
    for (const t of long) {
      const description = String(glossaryTermMetadata(t).description);
      const kept = description.replace(/[….]$/, "");
      expect(t.definition.startsWith(kept), t.slug).toBe(true);
      expect(t.definition.charAt(kept.length), t.slug).toMatch(/^[\s.,;:!?]$/);
    }
  });
});
