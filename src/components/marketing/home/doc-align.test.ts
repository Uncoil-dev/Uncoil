import { describe, expect, it } from "vitest";
import { docOffset } from "./doc-align";

describe("docOffset", () => {
  it("shifts the grid up by the element's distance from the page top", () => {
    expect(docOffset(0)).toBe("center 0px");
    expect(docOffset(1234.6)).toBe("center -1235px");
  });
});
