import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const hookState = vi.hoisted(() => ({ value: null as string | null, set: null as ((v: string | null) => void) | null }));
vi.mock("react", async (orig) => {
  const actual = await orig<typeof import("react")>();
  return {
    ...actual,
    useState: () => [hookState.value, (v: string | null) => { hookState.value = v; hookState.set?.(v); }],
  };
});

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

  it("swaps the broken picture for the initial when the image fails to load", () => {
    hookState.value = null;
    const before = UserAvatar({ image: "/broken.png", name: "ada", size: 28 }) as { type: string; props: { onError: () => void } };
    expect(before.type).toBe("img");
    before.props.onError();
    expect(hookState.value).toBe("/broken.png");
    const after = UserAvatar({ image: "/broken.png", name: "ada", size: 28 }) as { type: string };
    expect(after.type).toBe("span");
    hookState.value = null;
  });
});
