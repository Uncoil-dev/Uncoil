const BASE_URL = "https://www.uncoil.dev";

export type FeedRelease = { code: string; date: string; items: string[] };

export function escapeXml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Split a release note into plain and `inline code` segments so the page can style code and plain-text consumers can drop the backticks. */
export function splitInlineCode(text: string): { text: string; code: boolean }[] {
  return text
    .split(/`([^`]+)`/)
    .map((part, i) => ({ text: part, code: i % 2 === 1 }))
    .filter((part) => part.text !== "");
}

/** True for a real calendar date written as YYYY-MM-DD. */
function isCalendarDate(date: string) {
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date);
}

/** Parse dated releases out of the release log, newest first. Entries with an impossible date are dropped; equal dates keep file order. */
export function parseReleases(source: string): FeedRelease[] {
  const releases = [...source.matchAll(/^## \[(.+?)\] — (\d{4}-\d{2}-\d{2})\n([\s\S]*?)(?=^## |(?![\s\S]))/gm)].map((m) => ({
    code: m[1],
    date: m[2],
    items: [...m[3].matchAll(/^- (.+)$/gm)].map((i) => i[1]).filter((t) => !/^none\.?$/i.test(t.trim())),
  }));
  return releases.filter((r) => isCalendarDate(r.date)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export type LogRelease = { code: string; date: string | null; groups: { name: string; items: string[] }[] };

/** Parse every release-log section, including the undated Unreleased one, with its items grouped by heading. */
export function parseReleaseLog(source: string): LogRelease[] {
  return [...source.matchAll(/^## \[(.+?)\](?: — (\d{4}-\d{2}-\d{2}))?\n([\s\S]*?)(?=^## |(?![\s\S]))/gm)].map((match) => ({
    code: match[1],
    date: match[2] ?? null,
    groups: [...match[3].matchAll(/^### (.+)\n([\s\S]*?)(?=^### |(?![\s\S]))/gm)]
      .map((g) => ({
        name: g[1],
        items: [...g[2].matchAll(/^- (.+)$/gm)].map((i) => i[1]).filter((t) => !/^none\.?$/i.test(t.trim())),
      }))
      .filter((g) => g.items.length > 0),
  }));
}

export function buildChangelogRss(releases: FeedRelease[]) {
  const items = releases
    .map((r) => {
      const link = `${BASE_URL}/changelog#release-${r.code}`;
      const summary = r.items.slice(0, 5).map((t) => splitInlineCode(t).map((p) => p.text).join("")).join(" ");
      return `
    <item>
      <title>${escapeXml(`Release ${r.code}`)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <description>${escapeXml(summary)}</description>
      <pubDate>${new Date(`${r.date}T00:00:00Z`).toUTCString()}</pubDate>
    </item>`;
    })
    .join("");
  const last = releases[0] ? new Date(`${releases[0].date}T00:00:00Z`).toUTCString() : new Date(0).toUTCString();
  return `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
  <title>Uncoil Changelog</title>
  <link>${BASE_URL}/changelog</link>
  <description>Release notes for Uncoil.</description>
  <language>en</language>
  <lastBuildDate>${last}</lastBuildDate>
  <atom:link href="${BASE_URL}/changelog/rss.xml" rel="self" type="application/rss+xml"/>${items}
</channel>
</rss>`;
}
