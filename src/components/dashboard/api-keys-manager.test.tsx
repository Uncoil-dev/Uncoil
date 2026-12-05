import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApiKeysView, NewKeyNotice } from "./api-keys-manager";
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
});
