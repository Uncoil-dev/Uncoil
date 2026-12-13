import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { sandboxWorkspace } from "../sandbox-data";
import { CapturedWorkspace } from "./captured-workspace";

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard/p1/settings",
  useRouter: () => ({ push: () => {}, replace: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));

describe("Settings page header", () => {
  it("has only the page title, without the time range, environment, filters or Create new that do nothing there", () => {
    const html = renderToStaticMarkup(createElement(CapturedWorkspace, { workspace: sandboxWorkspace, segments: ["settings"] }));
    expect(html).toContain("uncoil-page-title");
    expect(html).toContain(">Settings<");
    expect(html).not.toContain("Past 1 day");
    expect(html).not.toContain("Create new");
    expect(html).not.toContain('aria-label="Environment"');
  });
});
