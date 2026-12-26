import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/marketing/landing/reveal", () => ({ Reveal: ({ children }: { children: unknown }) => children }));
vi.mock("./page-kit", () => ({ SECTION_Y: "" }));
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CodeSection, snippets } from "./code-section";

const tsSdk = readFileSync("packages/ts-sdk/src/index.ts", "utf8");
const pySdk = readFileSync("packages/python-sdk/src/uncoil/__init__.py", "utf8");
const tsExports = new Set([
  ...[...tsSdk.matchAll(/^export (?:async )?(?:function|class|const|interface|type) (\w+)/gm)].map((m) => m[1]),
  ...[...tsSdk.matchAll(/^export \{([^}]*)\} from/gm)].flatMap((m) => m[1].split(",").map((n) => n.replace(/^\s*type\s+/, "").trim())),
]);
const pyNames = new Set([...pySdk.matchAll(/^(?:def|class) (\w+)/gm)].map((m) => m[1]));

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

  it("pass a cost function wherever they set a cost limit, because the limit counts only what it returns", () => {
    for (const [slug, snippet] of Object.entries(snippets)) {
      if (/maxCost\w*:/.test(snippet.ts)) expect(snippet.ts, `${slug} typescript`).toContain("calculateCost");
      if (/max_cost\w*=/.test(snippet.py ?? "")) expect(snippet.py, `${slug} python`).toContain("calculate_cost");
    }
  });

  it("offers Python for every snippet", () => {
    for (const [slug, snippet] of Object.entries(snippets)) {
      expect(snippet.py, slug).toBeTruthy();
    }
  });

  it("only import and call names the SDKs export", () => {
    for (const [slug, snippet] of Object.entries(snippets)) {
      for (const m of snippet.ts.matchAll(/import \{([^}]*)\} from "@uncoil\.dev\/sdk"/g)) {
        for (const name of m[1].split(",").map((n) => n.trim()).filter(Boolean)) {
          expect(tsExports.has(name), `${slug} typescript imports ${name}`).toBe(true);
        }
      }
      for (const m of (snippet.py ?? "").matchAll(/from uncoil import ([^\n]+)/g)) {
        for (const name of m[1].split(",").map((n) => n.trim())) {
          expect(pyNames.has(name), `${slug} python imports ${name}`).toBe(true);
        }
      }
      for (const m of (snippet.py ?? "").matchAll(/\buncoil\.(\w+)/g)) {
        expect(pyNames.has(m[1]), `${slug} python uses uncoil.${m[1]}`).toBe(true);
      }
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

  it("renders the scrollable code block as a labelled, keyboard-focusable region", () => {
    const html = renderToStaticMarkup(createElement(CodeSection, { snippet: snippets[Object.keys(snippets)[0]] }));
    expect(html).toMatch(/<pre[^>]*tabindex="0"[^>]*aria-label="Code sample"/);
  });
});
