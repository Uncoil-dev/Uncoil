import { createElement, isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Faq, linkPaths } from "./faq";

const linked = (text: string) =>
  linkPaths(text).flatMap((part) => (isValidElement<{ href: string }>(part) ? [part.props.href] : []));

describe("linkPaths", () => {
  it("links site pages named in an answer", () => {
    expect(linked("See /docs/evaluation and /security for details.")).toEqual(["/docs/evaluation", "/security"]);
  });

  it("leaves API paths and other non-site paths as plain text", () => {
    expect(linked("Set the base URL to your container's /v1 address.")).toEqual([]);
    expect(linked("POST to /api/ingest with your key.")).toEqual([]);
  });
});

describe("Faq", () => {
  it("links the complete observability guide next to the docs", () => {
    const html = renderToStaticMarkup(createElement(Faq));
    expect(html).toContain('href="/blog/ai-agent-observability-complete-guide"');
    expect(html).toContain('href="/docs"');
  });
});
