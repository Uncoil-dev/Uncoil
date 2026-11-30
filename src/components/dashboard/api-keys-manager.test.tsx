import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NewKeyNotice } from "./api-keys-manager";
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
