// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ArticleIndex } from "./front";
import { BlogTop } from "./blog-shelves";
import { topicName } from "./post-rows";

const post = { slug: "first", title: "First post", excerpt: "e", label: "Jan 1, 2026", minutes: 4, categories: ["cost-management"] };

describe("ArticleIndex", () => {
  it("names the article search box for screen readers", () => {
    const html = renderToStaticMarkup(createElement(ArticleIndex, { posts: [post], topics: ["cost-management"] }));
    expect(html).toMatch(/<input[^>]*aria-label="Search articles"/);
  });

  it("lists every article with a link and a tab per topic", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ ...post, slug: `post-${i}`, title: `Post ${i}` }));
    const html = renderToStaticMarkup(createElement(ArticleIndex, { posts: many, topics: ["cost-management"] }));
    expect(html.match(/href="\/blog\/post-\d+"/g)).toHaveLength(20);
    expect(html).toContain("Cost management");
  });
});

describe("BlogTop", () => {
  it("leads with the newest article and its own picture", () => {
    const html = renderToStaticMarkup(createElement(BlogTop, { total: 2, lead: { ...post, image: "/media/first-hero.png", alt: "A first trace" }, latest: [{ ...post, slug: "second", title: "Second post" }], topics: [{ name: "cost-management", posts: [post] }] }));
    expect(html).toMatch(/<a[^>]*href="\/blog\/first"[^>]*>.*First post.*alt="A first trace"/);
    expect(html).toContain('href="/blog/second"');
    expect(html).toContain('href="#topic-cost-management"');
  });

  it("writes a topic slug the way a reader says it", () => {
    expect(topicName("platform-comparison")).toBe("Platform comparison");
  });
});

describe("TopicShelf", () => {
  it("splits a topic into pages of three and keeps every article link in the markup", async () => {
    const { TopicShelf, shelfPages } = await import("./topic-shelf");
    expect(shelfPages([1, 2, 3, 4, 5, 6, 7]).map((p) => p.length)).toEqual([3, 3, 1]);
    const posts = Array.from({ length: 7 }, (_, i) => ({ ...post, slug: `p-${i}`, title: `P ${i}` }));
    const html = renderToStaticMarkup(createElement(TopicShelf, { topic: { name: "engineering", posts } }));
    expect(html.match(/href="\/blog\/p-\d"/g)).toHaveLength(7);
    expect(html).toContain("Page 1 of 3");
  });
});

describe("LatestTiles", () => {
  it("keeps every article link in the markup and shows six until more are loaded", async () => {
    const { LatestTiles } = await import("./blog-tiles");
    const many = Array.from({ length: 10 }, (_, i) => ({ ...post, slug: `post-${i}`, title: `Post ${i}` }));
    const html = renderToStaticMarkup(createElement(LatestTiles, { posts: many }));
    expect(html.match(/href="\/blog\/post-\d+"/g)).toHaveLength(10);
    expect(html.match(/<li hidden="">/g)).toHaveLength(4);
    expect(html).toContain("Showing 6 of 10");
  });

  it("draws the same pixel strip for an article on every load", async () => {
    const { stripBars } = await import("./blog-tiles");
    expect(stripBars("first", 26)).toEqual(stripBars("first", 26));
    expect(stripBars("first", 26)).not.toEqual(stripBars("second", 26));
    expect(stripBars("first", 26).every((h) => h >= 1 && h <= 4)).toBe(true);
  });
});
