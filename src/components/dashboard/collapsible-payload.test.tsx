// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CollapsiblePayload } from "./collapsible-payload";

describe("CollapsiblePayload", () => {
  it("renders small payloads as a plain block with no toggle", () => {
    const html = renderToStaticMarkup(<CollapsiblePayload text="hello" />);
    expect(html).toContain("hello");
    expect(html).not.toContain("Show all");
  });

  it("keeps the full text out of the page until expanded", () => {
    const tail = "TAIL_MARKER";
    const text = `${"a".repeat(30_000)}${tail}`;
    const html = renderToStaticMarkup(<CollapsiblePayload text={text} />);
    expect(html).not.toContain(tail);
    expect(html).toContain("Show all");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Preview of 29.3 KB");
  });

  it("shows previews for embedded images and none for svg", () => {
    const text = JSON.stringify({ img: "data:image/png;base64,iVBORw0KGgo=", bad: "data:image/svg+xml;base64,PHN2Zz4=" });
    const html = renderToStaticMarkup(<CollapsiblePayload text={text} />);
    expect(html.match(/<img /g)).toHaveLength(1);
    expect(html).toContain('src="data:image/png;base64,iVBORw0KGgo="');
    expect(renderToStaticMarkup(<CollapsiblePayload text="hello" />)).not.toContain("<img");
  });

  it("labels payloads the SDK cut", () => {
    const html = renderToStaticMarkup(<CollapsiblePayload text={'{"a": "xx… [truncated 1234 chars]'} />);
    expect(html).toContain("Truncated by SDK");
    expect(html).toContain("1,234 chars cut");
  });
});
