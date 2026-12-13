// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ArticleIndex, BlogFront } from "./front";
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

describe("BlogFront", () => {
  it("opens on the newest article with its own picture", () => {
    const html = renderToStaticMarkup(createElement(BlogFront, { total: 1, shelves: [{ name: "Newest", post: { ...post, image: "/media/first-hero.png", alt: "A first trace" } }] }));
    expect(html).toMatch(/aria-selected="true"[^>]*>Newest/);
    expect(html).toMatch(/<a[^>]*href="\/blog\/first"[^>]*>.*alt="A first trace".*First post/);
  });

  it("writes a topic slug the way a reader says it", () => {
    expect(topicName("platform-comparison")).toBe("Platform comparison");
  });
});
