import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppVersionLink, appVersionHref } from "./app-version-link";

describe("AppVersionLink", () => {
  it("shows the version with a Beta tag linked to its release", () => {
    const html = renderToStaticMarkup(createElement(AppVersionLink, { version: "v0.21.0" }));
    expect(html).toContain("v0.21.0");
    expect(html).toContain("Beta");
    expect(html).toContain("releases/tag/v0.21.0");
  });

  it("renders nothing for a malformed version", () => {
    expect(renderToStaticMarkup(createElement(AppVersionLink, { version: "main" }))).toBe("");
    expect(appVersionHref("")).toBeNull();
  });
});
