import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/marketing/landing/reveal", () => ({ Reveal: () => null }));
vi.mock("./page-kit", () => ({ SECTION_Y: "" }));
import { snippets } from "./code-section";

describe("setup snippets", () => {
  it("import every SDK name a snippet uses", () => {
    for (const [slug, snippet] of Object.entries(snippets)) {
      if (snippet.py?.includes("UncoilClient(")) {
        expect(snippet.py, `${slug} python`).toMatch(/import[^\n]*UncoilClient/);
      }
      if (snippet.ts.includes("new UncoilClient(")) {
        expect(snippet.ts, `${slug} typescript`).toMatch(/import[^\n]*UncoilClient/);
      }
      if (/\bclient\./.test(snippet.ts)) {
        expect(snippet.ts, `${slug} typescript`).toMatch(/(const|let) client\b/);
      }
    }
  });

  it("offers Python for every snippet", () => {
    for (const [slug, snippet] of Object.entries(snippets)) {
      expect(snippet.py, slug).toBeTruthy();
    }
  });

  it("pass the same trace options in Python as in TypeScript", () => {
    const options: [string, string][] = [["environment", "environment"], ["release", "release"], ["sessionId", "session_id"], ["endUserId", "end_user_id"]];
    for (const [slug, snippet] of Object.entries(snippets)) {
      for (const [tsKey, pyKey] of options) {
        if (new RegExp(`\\b${tsKey}:`).test(snippet.ts)) {
          expect(snippet.py, `${slug} python ${pyKey}`).toMatch(new RegExp(`\\b${pyKey}=`));
        }
      }
    }
  });
});
