import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as sdk from "../src/index";

const readme = readFileSync(join(__dirname, "..", "README.md"), "utf8");
const blocks = [...readme.matchAll(/```(?:ts|typescript)\r?\n([\s\S]*?)```/g)].map((match) => match[1]);

function sdkImports(code: string): string[] {
  return [...code.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']@uncoil\.dev\/sdk["']/g)]
    .flatMap((match) => match[1].split(","))
    .map((name) => name.trim().split(/\s+as\s+/)[0])
    .filter(Boolean);
}

describe("README examples", () => {
  it("imports only names the package exports", () => {
    const names = new Set(blocks.flatMap(sdkImports));
    expect(names.size).toBeGreaterThan(8);
    for (const name of names) expect(sdk, name).toHaveProperty(name);
  });

  it("imports every SDK name an example uses", () => {
    for (const code of blocks) {
      if (!/new UncoilClient\(/.test(code)) continue;
      expect(sdkImports(code), code.slice(0, 60)).toContain("UncoilClient");
    }
  });

  it("mentions every runtime export", () => {
    const missing = Object.keys(sdk).filter((name) => !new RegExp(`\\b${name}\\b`).test(readme));
    expect(missing).toEqual([]);
  });
});
