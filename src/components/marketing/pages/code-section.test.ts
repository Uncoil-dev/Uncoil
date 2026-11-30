import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/marketing/landing/reveal", () => ({ Reveal: () => null }));
vi.mock("./page-kit", () => ({ SECTION_Y: "" }));
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { snippets } from "./code-section";

const tsSdk = readFileSync(resolve(process.cwd(), "packages/ts-sdk/src/index.ts"), "utf8");
const pySdk = readFileSync(resolve(process.cwd(), "packages/python-sdk/src/uncoil/__init__.py"), "utf8");

function tsExports(): Set<string> {
  const names = new Set<string>();
  for (const m of tsSdk.matchAll(/^export (?:async )?(?:function|const|class) (\w+)/gm)) names.add(m[1]);
  for (const m of tsSdk.matchAll(/^export \{([^}]*)\}/gm)) {
    for (const part of m[1].split(",")) {
      const name = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/).pop();
      if (name) names.add(name);
    }
  }
  return names;
}

function pyNames(): Set<string> {
  const names = new Set<string>();
  for (const m of pySdk.matchAll(/^(?:def|class) (\w+)/gm)) names.add(m[1]);
  for (const m of pySdk.matchAll(/^from \.\w+ import (.+)$/gm)) for (const n of m[1].split(",")) names.add(n.trim().split(/\s+as\s+/).pop()!);
  return names;
}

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

  it("only import names the published SDKs export", () => {
    const ts = tsExports();
    const py = pyNames();
    for (const [slug, snippet] of Object.entries(snippets)) {
      for (const m of snippet.ts.matchAll(/import \{([^}]*)\} from "@uncoil\.dev\/sdk"/g)) {
        for (const name of m[1].split(",").map((n) => n.trim()).filter(Boolean)) {
          expect(ts.has(name), `${slug} typescript imports ${name}`).toBe(true);
        }
      }
      for (const m of (snippet.py ?? "").matchAll(/^from uncoil import (.+)$/gm)) {
        for (const name of m[1].split(",").map((n) => n.trim())) {
          expect(py.has(name), `${slug} python imports ${name}`).toBe(true);
        }
      }
      for (const m of (snippet.py ?? "").matchAll(/\buncoil\.(\w+)/g)) {
        expect(py.has(m[1]), `${slug} python uses uncoil.${m[1]}`).toBe(true);
      }
    }
  });
});
