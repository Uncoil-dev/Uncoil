// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { shouldShowPicture, UserAvatar } from "./user-avatar";

describe("UserAvatar", () => {
  it("reserves its box and shows the initial when there is no picture", () => {
    const html = renderToStaticMarkup(createElement(UserAvatar, { image: null, name: "ada", size: 28 }));
    expect(html).toContain(">A<");
    expect(html).toContain("width:28px");
    expect(html).toContain("height:28px");
  });

  it("gives the picture its dimensions so the page does not shift", () => {
    const html = renderToStaticMarkup(createElement(UserAvatar, { image: "/a.png", name: "ada", size: 56, alt: "Your profile picture" }));
    expect(html).toMatch(/<img[^>]*width="56"[^>]*height="56"/);
    expect(html).toContain('alt="Your profile picture"');
  });

  it("falls back only for the address that failed, so a new upload is tried again", () => {
    expect(shouldShowPicture("/a.png", "/a.png")).toBe(false);
    expect(shouldShowPicture("/b.png", "/a.png")).toBe(true);
    expect(shouldShowPicture(null, null)).toBe(false);
  });
});
