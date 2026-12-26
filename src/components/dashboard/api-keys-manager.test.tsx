import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApiKeysView, NewKeyNotice, expiryText } from "./api-keys-manager";
import { COPY_FAILED_LABEL } from "./scores/copy-feedback";

const render = (copyStatus: string | null) =>
  renderToStaticMarkup(createElement(NewKeyNotice, { newKey: "uncoil_sk_live_test", copyStatus, onCopy: () => {} }));

describe("NewKeyNotice", () => {
  it("tells the user to copy by hand and shows no check mark when the clipboard refused the key", () => {
    const html = render(COPY_FAILED_LABEL);
    expect(html).toContain(COPY_FAILED_LABEL);
    expect(html).not.toContain("lucide-check");
  });

  it("shows the check mark and announces Copied only after a successful copy", () => {
    expect(render("Copied")).toContain("lucide-check");
    expect(render("Copied")).toMatch(/role="status"[^>]*>Copied</);
    expect(render(null)).not.toContain("lucide-check");
  });
});

describe("ApiKeysView", () => {
  const view = (over: Partial<Parameters<typeof ApiKeysView>[0]> = {}) =>
    renderToStaticMarkup(
      createElement(ApiKeysView, { masked: "uncoil_sk_live_************abcd", createdAt: null, lastUsedAt: null, rotating: false, rotateError: null, newKey: null, copyStatus: null, onRotate: () => {}, onCopy: () => {}, ...over }),
    );

  it("shows the masked key, its status and the labelled scene", () => {
    const html = view();
    expect(html).toContain("uncoil_sk_live_************abcd");
    expect(html).toContain("Never");
    expect(html).toContain("Unknown");
    expect(html).toContain("A robot hands a yellow key to a project box");
  });

  it("swaps the masked key for the one-time notice after a rotate", () => {
    const html = view({ newKey: "uncoil_sk_live_fresh" });
    expect(html).toContain("Copy your new key now");
    expect(html).not.toContain("************abcd");
  });

  it("shows what the key can do and when it expires", () => {
    const html = view({ scope: "ingest", expiresAt: Date.UTC(2027, 2, 9) });
    expect(html).toContain("Send data only");
    expect(html).toContain("9 Mar 2027");
  });

  it("says a paused key is paused, why, and how to get it back", () => {
    expect(view()).not.toContain("paused");
    const html = view({ paused: true, pausedAt: Date.now() });
    expect(html).toContain("This key was paused just now");
    expect(html).toContain("300 calls a minute");
    expect(html).toContain("Turn it back on");
    expect(view({ paused: true, newKey: "uncoil_sk_live_fresh" })).not.toContain("Turn it back on");
    const member = view({ paused: true, canAdmin: false });
    expect(member).toContain("This key is paused");
    expect(member).not.toContain("Turn it back on");
  });

  it("opens the new key choices only when asked", () => {
    expect(view()).not.toContain("What can it do");
    const html = view({ choosing: true });
    expect(html).toContain("What can it do");
    expect(html).toContain("Read only");
    expect(html).toContain("1 year");
  });
});

describe("expiryText", () => {
  it("reads never, a future date, or expired", () => {
    const now = Date.UTC(2026, 11, 9);
    expect(expiryText(null, now)).toBe("Never");
    expect(expiryText(Date.UTC(2027, 0, 8), now)).toBe("8 Jan 2027");
    expect(expiryText(Date.UTC(2026, 11, 1), now)).toBe("Expired 1 Dec 2026");
  });
});
