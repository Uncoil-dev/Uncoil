import { describe, expect, it } from "vitest";
import { pickSimilarFilter } from "./similar-runs";

describe("pickSimilarFilter", () => {
  it("prefers the error group for a failed run", () => {
    expect(pickSimilarFilter({ errorGroup: "00ab12cd34ef56ab", path: "1f2e" })).toMatchObject({ key: "errorGroup", value: "00ab12cd34ef56ab" });
  });
  it("falls back to the step path for a healthy run", () => {
    expect(pickSimilarFilter({ errorGroup: null, path: "1f2e3d4c" })).toMatchObject({ key: "path", value: "1f2e3d4c" });
  });
  it("ignores ids that Tracing would reject", () => {
    expect(pickSimilarFilter({ errorGroup: "666fce6f0861aa", path: null })).toMatchObject({ key: "errorGroup" });
    expect(pickSimilarFilter({ errorGroup: "nope", path: "'; drop" })).toBeNull();
  });
});
