import { describe, expect, it } from "vitest";
import { buildBlogRss } from "./blog-feed";
import type { BlogPost } from "./markdoc-blog";

function post(overrides: Partial<BlogPost>): BlogPost {
  return {
    title: "Title",
    slug: "title",
    excerpt: "Excerpt",
    author: "Ada Lovelace",
    categories: [],
    publishedAt: "2026-01-02T00:00:00Z",
    ...overrides,
  } as BlogPost;
}

describe("blog rss feed", () => {
  it("escapes text, drops control characters and uses absolute links", () => {
    const xml = buildBlogRss([
      post({ title: 'A <b> & "c"\u0001', slug: "a-post", categories: ["R&D"] }),
    ]);
    expect(xml).toContain("<title>A &lt;b&gt; &amp; &quot;c&quot;</title>");
    expect(xml).toContain("<link>https://www.uncoil.dev/blog/a-post</link>");
    expect(xml).toContain("<category>R&amp;D</category>");
  });

  it("names the author with dc:creator, not an invalid author element", () => {
    const xml = buildBlogRss([post({})]);
    expect(xml).toContain("<dc:creator>Ada Lovelace</dc:creator>");
    expect(xml).not.toContain("<author>");
    expect(xml).toContain('xmlns:dc="http://purl.org/dc/elements/1.1/"');
  });

  it("uses the newest item date as lastBuildDate so output is stable", () => {
    const xml = buildBlogRss([
      post({ slug: "old", publishedAt: "2026-01-02T00:00:00Z" }),
      post({ slug: "new", publishedAt: "2026-01-01T00:00:00Z", updatedAt: "2026-03-04T00:00:00Z" }),
    ]);
    expect(xml).toContain("<lastBuildDate>Wed, 04 Mar 2026 00:00:00 GMT</lastBuildDate>");
  });

  it("lists items newest first by the pubDate they show", () => {
    const xml = buildBlogRss([
      post({ slug: "recent", publishedAt: "2026-03-01T00:00:00Z" }),
      post({ slug: "updated-old", publishedAt: "2026-01-01T00:00:00Z", updatedAt: "2026-05-01T00:00:00Z" }),
    ]);
    expect(xml.indexOf("/blog/updated-old")).toBeLessThan(xml.indexOf("/blog/recent"));
  });

  it("omits lastBuildDate instead of the 1970 epoch when there are no posts", () => {
    const xml = buildBlogRss([]);
    expect(xml).not.toContain("lastBuildDate");
    expect(xml).not.toContain("1970");
    expect(xml).toContain("</channel>");
  });
});

describe("blog feed discovery", () => {
  it("serves the feed as application/rss+xml", async () => {
    const { GET } = await import("@/app/(frontend)/blog/rss.xml/route");
    const response = await GET();
    expect(response.headers.get("Content-Type")).toMatch(/^application\/rss\+xml/);
  });

  it("advertises the feed from the blog index for feed readers", async () => {
    const { withBlogFeed } = await import("./blog-feed");
    const metadata = withBlogFeed({ title: "Blog", alternates: { canonical: "/blog" } });
    expect(metadata.alternates?.types).toMatchObject({ "application/rss+xml": "/blog/rss.xml" });
    expect(metadata.alternates?.canonical).toBe("/blog");
  });
});
