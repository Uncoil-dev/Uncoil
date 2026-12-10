// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IDEAS_BOARD_URL } from "@/lib/community";
import { roadmapShipped, roadmapStages } from "@/components/marketing/company/roadmap-data";
import RoadmapPage from "./page";

describe("Roadmap page", () => {
  it("sends feature requests to the ideas board and lists only the stages being worked on", () => {
    const html = renderToStaticMarkup(RoadmapPage());
    expect(html).toContain(`href="${IDEAS_BOARD_URL}"`);
    expect(html).toContain(">Request a feature<");
    expect(html).not.toContain("Enterprise phase");
  });

  it("shows every roadmap item once, each in its own stage", () => {
    const html = renderToStaticMarkup(RoadmapPage());
    const all = roadmapStages.flatMap((s) => s.items);
    expect(new Set(all).size).toBe(all.length);
    for (const item of all) expect(html).toContain(item.replace(/&/g, "&amp;"));
    expect(roadmapStages.map((s) => s.items.length)).toEqual([17, 4, 3]);
  });

  it("files every shipped item under one area and links the full record in the changelog", () => {
    const html = renderToStaticMarkup(RoadmapPage());
    expect(roadmapShipped.flatMap((a) => a.items)).toEqual([...roadmapStages[0].items]);
    expect(html).toContain('href="/changelog"');
  });

  it("claims only the data region that is live", () => {
    const html = renderToStaticMarkup(RoadmapPage());
    expect(html).toContain("EU data residency");
    expect(html).not.toMatch(/EU\/US|US data residency/);
  });
});
