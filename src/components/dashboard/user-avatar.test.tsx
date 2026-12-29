// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { shouldShowPicture, UserAvatar } from "./user-avatar";

describe("UserAvatar", () => {
  const face = (props: { id?: string; name: string }) => renderToStaticMarkup(createElement(UserAvatar, { image: null, size: 28, ...props }));

  it("shows the account's face in its box when there is no picture, the same one after a new name", () => {
    expect(face({ id: "u1", name: "ada" })).toMatch(/<svg width="28" height="28"[^]*<rect/);
    expect(face({ id: "u1", name: "ada" })).toBe(face({ id: "u1", name: "Ada Lovelace" }));
    expect(face({ id: "u1", name: "ada" })).not.toBe(face({ id: "u2", name: "ada" }));
  });

  it("keeps every square of the face inside its box at the sizes in use", () => {
    for (const size of [28, 32, 100]) {
      const html = renderToStaticMarkup(createElement(UserAvatar, { id: "u1", name: "ada", size }));
      for (const [, x, y, side] of html.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)"/g)) {
        expect(Math.max(Number(x), Number(y)) + Number(side)).toBeLessThanOrEqual(size);
      }
    }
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
