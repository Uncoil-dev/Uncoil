import { describe, expect, it } from "vitest";
import { getDocs } from "@/lib/markdoc-docs";
import { STARTS } from "./docs-starts";

describe("docs front page", () => {
  it("points every start tile at a guide that exists", () => {
    const slugs = new Set(getDocs().map((doc) => doc.slug));
    for (const start of STARTS) for (const [, slug] of start.links) expect(slugs.has(slug), slug).toBe(true);
  });
});
