import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DOUBTS } from "./faq-data";

const root = new URL("../../../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const doubt = (id: string) => DOUBTS.find((d) => d.id === id)!;

describe("homepage questions", () => {
  it("quotes the per-step overhead the SDK readmes measure", () => {
    const ts = read("packages/ts-sdk/README.md").match(/adds about ([\d.]+ ms)/)![1];
    const py = read("packages/python-sdk/README.md").match(/adds about ([\d.]+ ms)/)![1];
    expect(doubt("overhead").figure).toBe(ts);
    expect(doubt("overhead").answer).toContain(`${ts} in TypeScript and ${py} in Python`);
  });

  it("names the license the repository ships under", () => {
    expect(read("LICENSE").split("\n")[0]).toBe(`${doubt("open").figure} License`);
  });

  it("draws every topic icon on the 12x12 grid", () => {
    for (const d of DOUBTS) expect(d.icon.map((row) => row.length)).toEqual(Array(12).fill(12));
  });
});
