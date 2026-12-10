// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { JournalHero, TraceArchive, topicIcon } from "./journal";

const posts = [{ slug: "first", title: "First post", excerpt: "e", date: "2026-01-01", label: "Jan 1", minutes: 4, categories: ["tracing"] }];

describe("TraceArchive", () => {
  it("names the article search box for screen readers", () => {
    const html = renderToStaticMarkup(createElement(TraceArchive, { posts, categories: ["tracing"] }));
    expect(html).toMatch(/<input[^>]*aria-label="Search articles"/);
  });

  it("keeps every article link in the markup when the list is folded", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ ...posts[0], slug: `post-${i}`, title: `Post ${i}` }));
    const html = renderToStaticMarkup(createElement(TraceArchive, { posts: many, categories: [] }));
    expect(html.match(/href="\/blog\/post-\d+"/g)).toHaveLength(20);
    expect(html).toContain("Show all 20 articles");
  });
});

describe("JournalHero", () => {
  it("features the newest article with its own picture", () => {
    const html = renderToStaticMarkup(createElement(JournalHero, { posts: [{ ...posts[0], image: "/media/first-hero.png", alt: "A first trace" }], total: 1 }));
    expect(html).toMatch(/<a[^>]*href="\/blog\/first"[^>]*>.*Newest.*alt="A first trace".*First post/);
  });

  it("gives a topic without its own icon the page icon", () => {
    expect(topicIcon("security")).toBe("lock");
    expect(topicIcon("something-new")).toBe("sheet");
  });
});
