import type { BlogPost } from "@/lib/markdoc-blog";
import { pageMetadata } from "@/lib/seo";

const BASE_URL = "https://www.uncoil.dev";

export function escapeXml(text: string) {
  return text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function rssDate(value: string) {
  return new Date(value).toUTCString();
}

/**
 * Builds the blog RSS document. The author is emitted as dc:creator because
 * RSS 2.0 requires the author element to hold an email address. lastBuildDate
 * is the newest item date so the feed is identical between builds.
 */
export function buildBlogRss(posts: BlogPost[]) {
  const dated = posts.map((post) => ({ post, date: post.updatedAt ?? post.publishedAt }));
  const items = dated
    .map(({ post, date }) => {
      const link = escapeXml(`${BASE_URL}/blog/${post.slug}`);
      return `
    <item>
      <title>${escapeXml(post.title)}</title>
      <link>${link}</link>
      <guid isPermaLink="true">${link}</guid>
      <description>${escapeXml(post.excerpt)}</description>
      <pubDate>${rssDate(date)}</pubDate>
      <dc:creator>${escapeXml(post.author)}</dc:creator>${post.categories
        .map((category) => `\n      <category>${escapeXml(category)}</category>`)
        .join("")}
    </item>`;
    })
    .join("");
  const newest = dated.reduce<number>((max, { date }) => Math.max(max, Date.parse(date) || 0), 0);

  return `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel>
  <title>Uncoil Blog</title>
  <link>${BASE_URL}/blog</link>
  <description>Engineering insights, agent patterns, and production AI from the Uncoil team.</description>
  <language>en</language>${newest ? `\n  <lastBuildDate>${new Date(newest).toUTCString()}</lastBuildDate>` : ""}
  <atom:link href="${BASE_URL}/blog/rss.xml" rel="self" type="application/rss+xml"/>${items}
</channel>
</rss>`;
}

const blogIndexBase = pageMetadata({
  title: "AI agent observability blog",
  description:
    "Guides on AI agent observability, tracing, evaluation, cost control and debugging in production, plus honest Uncoil vs alternatives comparisons.",
  path: "/blog",
});

/** Blog index metadata, including the feed link that lets readers and browsers auto-discover the RSS feed. */
export const blogIndexMetadata = {
  ...blogIndexBase,
  alternates: { ...blogIndexBase.alternates, types: { "application/rss+xml": "/blog/rss.xml" } },
};
