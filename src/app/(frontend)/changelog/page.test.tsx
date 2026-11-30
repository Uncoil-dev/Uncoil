// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IDEAS_BOARD_URL } from "@/lib/community";
import ChangelogPage from "./page";

describe("Changelog page", () => {
  it("ends with a link to the ideas board so readers can ask for what is missing", () => {
    const html = renderToStaticMarkup(ChangelogPage());
    expect(html).toContain(`href="${IDEAS_BOARD_URL}"`);
    expect(html).toContain(">Request a feature<");
  });
});
