import { isValidElement } from "react";
import { describe, expect, it } from "vitest";
import { linkPaths } from "./faq";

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
