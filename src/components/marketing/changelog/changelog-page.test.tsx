// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseReleaseLog } from "@/lib/changelog-feed";
import { areaOf, buildChapters, busiestAreas, matches, newestPerArea, splitLead } from "./changelog-data";
import { ChangelogPage } from "./changelog-page";

const feature = (n: number) => `- Feature ${n} is here. It does a thing.`;
const LOG = `# Log

## [Unreleased]

### Features
- Alerts can be sent to a Discord channel. A failed run posts once.
- Error groups have a Resolve button.
- Both SDK clients read \`UNCOIL_API_KEY\` from \`.env.local\` and \`.env\` files. Real values win.
${Array.from({ length: 12 }, (_, i) => feature(i)).join("\n")}

### Fixes
- Failed-run alerts now reach Slack.

### Breaking changes
- None.

## [0.2.0] — 2026-09-03

### SDK changes
- Added \`release\` context fields.

### Known limitations
- EU processing still uses US infrastructure.
`;
const chapters = buildChapters(parseReleaseLog(LOG));
const html = renderToStaticMarkup(createElement(ChangelogPage, { chapters }));

describe("changelog page", () => {
  it("splits a note after its first sentence without cutting file names", () => {
    expect(splitLead("Reads `.env.local` and `.env` files. Real values win.")).toEqual(["Reads `.env.local` and `.env` files.", "Real values win."]);
    expect(splitLead("One sentence only.")).toEqual(["One sentence only.", ""]);
  });

  it("files a note under the area its first sentence names, not one mentioned later", () => {
    expect(areaOf("Alerts can be sent to a Discord channel. A failed run posts once.").name).toBe("Alerts");
    expect(areaOf("The pricing page is redrawn. Alerts are mentioned.").name).toBe("Website");
    expect(areaOf("Something unplaceable.").name).toBe("Other");
  });

  it("names the undated chapter after the last release and folds headings outside the three tabs into Notes", () => {
    expect(chapters.map((c) => c.title)).toEqual(["Since 0.2.0", "0.2.0"]);
    expect(chapters[0].entries.some((e) => e.lead === "None.")).toBe(false);
    expect(chapters[1].entries.map((e) => e.kind)).toEqual(["SDK", "Notes"]);
  });

  it("counts product areas busiest first and gives the scene one newest change per area", () => {
    expect(busiestAreas(chapters).map((a) => [a.name, a.count])).toEqual([["Alerts", 2], ["SDKs", 2], ["Error groups", 1]]);
    const stones = newestPerArea(chapters, 6);
    expect(stones.map((e) => e.area)).toEqual(["Alerts", "Error groups", "SDKs", "Other"]);
    expect(stones[0].lead).toBe("Alerts can be sent to a Discord channel.");
  });

  it("filters by tab, area and every search word", () => {
    const all = chapters.flatMap((c) => c.entries);
    const count = (kind: "All" | "Fixes", area: string | null, query: string) => all.filter((e) => matches(e, { kind, area, query })).length;
    expect(count("Fixes", null, "")).toBe(1);
    expect(count("All", "Alerts", "")).toBe(2);
    expect(count("All", null, "discord ALERTS")).toBe(1);
    expect(count("All", null, "discord resolve")).toBe(0);
  });

  it("keeps every note in the markup when a long chapter is folded, and keeps the release anchors the feed links to", () => {
    expect(html).toContain("Feature 11 is here.");
    expect(html).toContain("Show all 16");
    expect(html).toContain('id="release-0.2.0"');
    expect(html).toContain('id="release-Unreleased"');
  });

  it("marks the kind filter as pressed buttons in a plain list, not a tablist", () => {
    expect(html).not.toContain('role="tab');
    expect(html).not.toContain("aria-selected");
    expect(html).toMatch(/<ul aria-label="Kind of change"/);
    expect(html.match(/<button[^>]*aria-pressed="true"/g)).toHaveLength(1);
  });

  it("walks the sections in order: what changed, where the work went, the log, how to keep up, start", () => {
    const marks = ["What changed, and when.", "Most of it lands in the product.", "Did your thing ship?", "Follow along, or ask for the next one.", "Ship with eyes open."];
    const at = marks.map((m) => html.indexOf(m));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    for (const href of ["/changelog/rss.xml", "/roadmap", "/sign-up", "/docs"]) expect(html).toContain(`href="${href}`);
  });
});
