// @vitest-environment node
import { describe, expect, it } from "vitest";
import { spansFor } from "./post-trace";

describe("spansFor", () => {
  it("places each part on the article timeline by where it starts and how long it runs", () => {
    expect(spansFor([100, 300, 900], 1100)).toEqual([
      { start: 0, length: 0.2 },
      { start: 0.2, length: 0.6 },
      { start: 0.8, length: 0.2 },
    ]);
  });
});
