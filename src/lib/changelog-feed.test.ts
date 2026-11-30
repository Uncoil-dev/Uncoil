import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildChangelogRss, escapeXml, parseReleaseLog, parseReleases, splitInlineCode } from "./changelog-feed";

const log = `# Log

## [Unreleased]

### Features
- Not shipped.

## [1.2.0] — 2026-02-03

### Features
- Added <b>tracing</b> & "alerts".

## [1.1.0] — 2026-01-01

### Fixes
- None.
- Fixed a bug.
`;

describe("changelog feed", () => {
  it("parses dated releases in order and skips unreleased", () => {
    const r = parseReleases(log);
    expect(r.map((x) => x.code)).toEqual(["1.2.0", "1.1.0"]);
    expect(r[1].items).toEqual(["Fixed a bug."]);
  });

  it("orders releases newest first and drops impossible dates", () => {
    const messy = `## [1.0.0] — 2026-01-01
- First.

## [1.2.0] — 2026-02-03
- Third.

## [9.9.9] — 2026-13-45
- Bad date.

## [1.1.0] — 2026-01-15
- Second.
`;
    const r = parseReleases(messy);
    expect(r.map((x) => x.code)).toEqual(["1.2.0", "1.1.0", "1.0.0"]);
    const xml = buildChangelogRss(r);
    expect(xml).not.toContain("Invalid Date");
    expect(xml).toContain("<lastBuildDate>Tue, 03 Feb 2026 00:00:00 GMT</lastBuildDate>");
  });

  it("escapes markup and keeps entry order", () => {
    const xml = buildChangelogRss(parseReleases(log));
    expect(xml).toContain("Added &lt;b&gt;tracing&lt;/b&gt; &amp; &quot;alerts&quot;.");
    expect(xml.indexOf("Release 1.2.0")).toBeLessThan(xml.indexOf("Release 1.1.0"));
    expect(xml).toContain('<rss version="2.0"');
    expect(xml).toContain("<pubDate>Tue, 03 Feb 2026 00:00:00 GMT</pubDate>");
    expect(xml).toContain("/changelog#release-1.2.0");
  });

  it("parses the full log with undated Unreleased and grouped items", () => {
    const r = parseReleaseLog(log);
    expect(r.map((x) => [x.code, x.date])).toEqual([["Unreleased", null], ["1.2.0", "2026-02-03"], ["1.1.0", "2026-01-01"]]);
    expect(r[0].groups).toEqual([{ name: "Features", items: ["Not shipped."] }]);
    expect(r[2].groups).toEqual([{ name: "Fixes", items: ["Fixed a bug."] }]);
  });

  it("splits inline code out of release notes and keeps backticks out of the feed", () => {
    expect(splitInlineCode("Set `UNCOIL_API_KEY` or `.env`.")).toEqual([
      { text: "Set ", code: false },
      { text: "UNCOIL_API_KEY", code: true },
      { text: " or ", code: false },
      { text: ".env", code: true },
      { text: ".", code: false },
    ]);
    const xml = buildChangelogRss(parseReleases("## [1.0.0] — 2026-01-01\n- Read `UNCOIL_HOST` first.\n"));
    expect(xml).toContain("<description>Read UNCOIL_HOST first.</description>");
  });

  it("escapes xml characters", () => {
    expect(escapeXml(`a&b<'">`)).toBe("a&amp;b&lt;&apos;&quot;&gt;");
  });

  it("lists each entry once per release in the release log", () => {
    const source = readFileSync(resolve(process.cwd(), "docs/releases.md"), "utf8");
    for (const release of source.split(/^## /m).slice(1)) {
      const entries = [...release.matchAll(/^- (.+)$/gm)].map((m) => m[1]).filter((t) => !/^none\.?$/i.test(t));
      const repeated = entries.filter((entry, i) => entries.indexOf(entry) !== i);
      expect(repeated, release.split("\n")[0]).toEqual([]);
    }
  });
});
