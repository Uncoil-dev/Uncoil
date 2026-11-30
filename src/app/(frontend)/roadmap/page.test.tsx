// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IDEAS_BOARD_URL } from "@/lib/community";
import RoadmapPage from "./page";

describe("Roadmap page", () => {
  it("sends feature requests to the ideas board and lists only the stages being worked on", () => {
    const html = renderToStaticMarkup(RoadmapPage());
    expect(html).toContain(`href="${IDEAS_BOARD_URL}"`);
    expect(html).toContain(">Request a feature<");
    expect(html).not.toContain("Enterprise phase");
  });
});
