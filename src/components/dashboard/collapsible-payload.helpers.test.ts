import { describe, expect, it } from "vitest";
import {
  PAYLOAD_COLLAPSE_THRESHOLD,
  PAYLOAD_PREVIEW_CHARS,
  extractPayloadImages,
  isEmptyToolResult,
  isLargePayload,
  truncatedChars,
  payloadPreview,
  payloadSizeLabel,
  pruneEmpty,
} from "./collapsible-payload.helpers";

describe("collapsible payload helpers", () => {
  it("collapses only text above the threshold", () => {
    expect(isLargePayload("x".repeat(PAYLOAD_COLLAPSE_THRESHOLD))).toBe(false);
    expect(isLargePayload("x".repeat(PAYLOAD_COLLAPSE_THRESHOLD + 1))).toBe(true);
  });

  it("cuts the preview to the preview length and leaves short text alone", () => {
    expect(payloadPreview("x".repeat(5_000))).toHaveLength(PAYLOAD_PREVIEW_CHARS);
    expect(payloadPreview("short")).toBe("short");
  });

  it("does not end a preview on half of an emoji and accepts a custom length", () => {
    const text = `${"x".repeat(PAYLOAD_PREVIEW_CHARS - 1)}😀tail`;
    expect(payloadPreview(text)).toBe("x".repeat(PAYLOAD_PREVIEW_CHARS - 1));
    expect(payloadPreview("abcdef", 3)).toBe("abc");
  });

  it("labels sizes in bytes, KB and MB using UTF-8 bytes", () => {
    expect(payloadSizeLabel("abc")).toBe("3 B");
    expect(payloadSizeLabel("é".repeat(600))).toBe("1.2 KB");
    expect(payloadSizeLabel("x".repeat(1_258_291))).toBe("1.2 MB");
  });

  it("finds raster data URIs and https image links, and ignores svg and other mimes", () => {
    const text = JSON.stringify({
      a: "data:image/png;base64,iVBORw0KGgo=",
      b: "data:image/svg+xml;base64,PHN2Zz4=",
      c: "see https://cdn.example.com/p/cat.JPG?w=2 and http://x.test/a.png and https://x.test/doc.pdf",
      d: "data:image/png;base64,iVBORw0KGgo=",
    });
    expect(extractPayloadImages(text)).toEqual([
      "data:image/png;base64,iVBORw0KGgo=",
      "https://cdn.example.com/p/cat.JPG?w=2",
    ]);
    expect(extractPayloadImages(Array(9).fill("https://x.test/a.png ").join(" ") + "https://x.test/b.png", 1)).toEqual(["https://x.test/a.png"]);
  });

  it("reads the cut size from the SDK truncation marker", () => {
    expect(truncatedChars(`${"x".repeat(10_000)}… [truncated 2500 chars]`)).toBe(2500);
    expect(truncatedChars("plain text")).toBeNull();
    expect(truncatedChars("start… [truncated 2500 chars] …end")).toBe(2500);
    expect(truncatedChars('["… [truncated 40 chars] … 3 items left out","a… [truncated 2 chars] …b"]')).toBe(42);
  });

  it("prunes null, empty strings, arrays and objects recursively but keeps 0 and false", () => {
    const input = { a: null, b: "", c: [], d: {}, e: 0, f: false, g: { h: null, i: [1, "", null, {}] }, j: { k: "" } };
    expect(pruneEmpty(input)).toEqual({ e: 0, f: false, g: { i: [1] } });
    expect(pruneEmpty({ a: null })).toBeUndefined();
    expect(pruneEmpty("text")).toBe("text");
  });

  it("flags tool results that carry nothing", () => {
    for (const empty of [undefined, null, "", "  ", "null", "[]", "{}", '""', "No results.", "[ ]", '"no results found"']) {
      expect(isEmptyToolResult(empty)).toBe(true);
    }
    for (const full of ["0", "false", '{"a":1}', "[0]", "Not found: 404", "ok"]) {
      expect(isEmptyToolResult(full)).toBe(false);
    }
  });
});
