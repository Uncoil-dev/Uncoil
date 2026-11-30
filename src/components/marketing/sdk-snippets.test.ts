import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sdkSource = readFileSync(new URL("../../../packages/ts-sdk/src/index.ts", import.meta.url), "utf8");

function exportedNames(source: string) {
  const names = new Set<string>();
  for (const m of source.matchAll(/^export\s+(?:async\s+)?(?:function|const|class|interface|type)\s+(\w+)/gm)) names.add(m[1]);
  for (const m of source.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const part of m[1].split(",")) {
      const name = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/).pop();
      if (name) names.add(name);
    }
  }
  return names;
}

function marketingFiles(dir: URL): URL[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
    if (entry.isDirectory()) return marketingFiles(url);
    return /\.tsx$/.test(entry.name) && !/explorations/.test(entry.name) ? [url] : [];
  });
}

describe("marketing SDK snippets", () => {
  it("only import names the TypeScript SDK exports", () => {
    const exported = exportedNames(sdkSource);
    expect(exported.has("traceAgent")).toBe(true);
    const unexported: string[] = [];
    for (const file of marketingFiles(new URL("./", import.meta.url))) {
      const source = readFileSync(file, "utf8");
      for (const m of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*'@uncoil\.dev\/sdk'/g)) {
        for (const part of m[1].split(",")) {
          const name = part.trim().split(/\s+as\s+/)[0];
          if (name && !exported.has(name)) unexported.push(`${file.pathname.split("/marketing/")[1]}: ${name}`);
        }
      }
    }
    expect(unexported).toEqual([]);
  });
});
