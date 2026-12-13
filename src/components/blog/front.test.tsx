// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ArticleIndex } from "./front";
import { BlogTop } from "./blog-shelves";
import { topicName } from "./post-rows";
import { PostTop } from "./post-top";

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
    expect(html).toMatch(/<a[^>]*href="\/blog\/first"[^>]*>.*alt="A first trace".*First post/);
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

describe("PostTop", () => {
  const base = { title: "T", excerpt: "E", date: "2026-09-03", dateLabel: "Sep 3, 2026", minutes: 9 };
  it("shows when an article was last edited, next to when it was published", () => {
    const html = renderToStaticMarkup(createElement(PostTop, { ...base, updated: "2026-12-13", updatedLabel: "Dec 13, 2026" }));
    expect(html).toMatch(/Published <time dateTime="2026-09-03">Sep 3, 2026<\/time>.*Updated <time dateTime="2026-12-13">Dec 13, 2026<\/time>/);
  });
  it("leaves out the updated date when the article was edited the day it was published", () => {
    const html = renderToStaticMarkup(createElement(PostTop, { ...base, updated: "2026-09-03T15:00", updatedLabel: "Sep 3, 2026" }));
    expect(html).not.toContain("Updated");
  });
});
