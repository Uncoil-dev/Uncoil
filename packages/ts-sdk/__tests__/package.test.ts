import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

describe("package metadata", () => {
  it("ships the license and readme next to dist", () => {
    expect(pkg.files).toEqual(expect.arrayContaining(["dist", "LICENSE", "README.md"]));
    expect(existsSync(join(root, "LICENSE"))).toBe(true);
  });

  it("declares module type, node floor and public provenance publishing", () => {
    expect(pkg.type).toBe("commonjs");
    expect(pkg.engines.node).toBe(">=18");
    expect(pkg.publishConfig).toEqual({ access: "public", provenance: true });
  });

  it("lists types first in the export map and points bins at built files", () => {
    expect(Object.keys(pkg.exports["."])[0]).toBe("types");
    for (const bin of Object.values<string>(pkg.bin)) expect(bin).toMatch(/^dist\//);
  });
});
