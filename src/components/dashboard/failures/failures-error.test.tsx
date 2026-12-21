import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FailuresError } from "./failures-error";

describe("FailuresError", () => {
  it("announces the failure and offers Try again", () => {
    const html = renderToStaticMarkup(createElement(FailuresError, { message: "Request failed (500)", onRetry: () => {} }));
    expect(html).toContain('role="alert"');
    expect(html).toContain("Request failed (500)");
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Try again<\/button>/);
  });
});
