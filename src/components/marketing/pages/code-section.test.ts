import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/marketing/landing/reveal", () => ({ Reveal: () => null }));
vi.mock("./page-kit", () => ({ SECTION_Y: "" }));
import { snippets } from "./code-section";
import { useCases } from "@/lib/use-cases";
import * as sdk from "../../../../packages/ts-sdk/src/index";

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

  it("give every use case page a snippet that calls real SDK exports with the options the SDK accepts", () => {
    const pySource = readFileSync(new URL("../../../../packages/python-sdk/src/uncoil/__init__.py", import.meta.url), "utf8");
    const traceAgentParams = /^def trace_agent\(([^)]*)\)/m.exec(pySource)?.[1] ?? "";
    for (const slug of Object.keys(useCases)) {
      const snippet = snippets[slug];
      expect(snippet, `${slug} has no snippet`).toBeDefined();
      for (const match of snippet!.ts.matchAll(/import \{([^}]*)\} from "@uncoil\.dev\/sdk"/g)) {
        for (const name of match[1]!.split(",").map((n) => n.trim()).filter(Boolean)) {
          expect(name in sdk, `${slug} imports ${name}, which the TypeScript SDK does not export`).toBe(true);
        }
      }
      for (const [, name] of snippet!.py!.matchAll(/\buncoil\.(\w+)/g)) {
        expect(new RegExp(`^(def|class) ${name}\\b`, "m").test(pySource), `${slug} calls uncoil.${name}, which the Python SDK does not define`).toBe(true);
      }
      for (const [, args] of snippet!.py!.matchAll(/@uncoil\.trace_agent\(([^\n]*)\)/g)) {
        for (const [, option] of args!.matchAll(/(\w+)=/g)) expect(traceAgentParams, `${slug} passes ${option} to trace_agent`).toContain(`${option}:`);
      }
      // A snippet that sets a release in one language must set it in the other.
      expect(/release[:=]/.test(snippet!.py!), `${slug} release option differs between languages`).toBe(/release:/.test(snippet!.ts));
    }
  });
});
