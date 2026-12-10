// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseReleaseLog } from "@/lib/changelog-feed";
import { areaOf, buildChapters, matches, splitLead } from "./changelog-data";
import { ChangelogPage, featured } from "./changelog-page";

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

  it("tops the page with the newest change that has a real product screen", () => {
    const pick = featured(chapters);
    expect(pick?.entry.lead).toBe("Alerts can be sent to a Discord channel.");
    expect(pick?.chapter.title).toBe("Since 0.2.0");
    expect(html).toContain("Newest in Alerts");
    expect(html).toContain("alerts-2.webp");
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

  it("marks the area and kind filters as pressed buttons in plain lists, one pressed in each", () => {
    expect(html).not.toContain('role="tab');
    expect(html).not.toContain("aria-selected");
    for (const label of ["Part of Uncoil", "Kind of change"]) {
      const list = html.match(new RegExp(`<ul aria-label="${label}"[\\s\\S]*?</ul>`))?.[0] ?? "";
      expect(list.match(/<button[^>]*aria-pressed="true"/g)).toHaveLength(1);
    }
  });

  it("walks the sections in order: the newest change, the counts, the log, how to keep up", () => {
    const marks = ["What changed, and when", "The log in numbers", "Did your thing ship?", "Follow along, or ask for the next one."];
    const at = marks.map((m) => html.indexOf(m));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    for (const href of ["/changelog/rss.xml", "/roadmap", "/sign-up", "/docs", "https://github.com/Uncoil-dev/Uncoil/releases"]) expect(html).toContain(`href="${href}`);
  });
});
