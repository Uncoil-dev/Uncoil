import { describe, expect, it } from "vitest";
import { isChunkLoadFailure, isNewBuild } from "./build-version";

describe("isNewBuild", () => {
  it("prompts only when both builds are known and differ", () => {
    expect(isNewBuild("abc", "def")).toBe(true);
    expect(isNewBuild("abc", "abc")).toBe(false);
    expect(isNewBuild("", "def")).toBe(false);
    expect(isNewBuild(undefined, "def")).toBe(false);
    expect(isNewBuild("abc", "")).toBe(false);
    expect(isNewBuild("abc", undefined)).toBe(false);
  });
});

describe("isChunkLoadFailure", () => {
  it("recognises the errors browsers raise for missing script chunks", () => {
    expect(isChunkLoadFailure(new Error("Loading chunk 123 failed."))).toBe(true);
    expect(isChunkLoadFailure(Object.assign(new Error("x"), { name: "ChunkLoadError" }))).toBe(true);
    expect(isChunkLoadFailure(new TypeError("Failed to fetch dynamically imported module: /_next/a.js"))).toBe(true);
    expect(isChunkLoadFailure("error loading dynamically imported module")).toBe(true);
  });
  it("ignores unrelated errors", () => {
    expect(isChunkLoadFailure(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isChunkLoadFailure(undefined)).toBe(false);
  });
});
