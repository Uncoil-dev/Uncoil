import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PathsPanel, pathLabel, pathsRequest, percent, panelOpenFromStorage } from "./paths-panel";

describe("summary panels start collapsed", () => {
  it("opens only for a stored open choice and keeps a stored closed choice closed", () => {
    expect(panelOpenFromStorage(null)).toBe(false);
    expect(panelOpenFromStorage("closed")).toBe(false);
    expect(panelOpenFromStorage("open")).toBe(true);
  });

  it("renders a collapsed disclosure button with aria-expanded false and no loading text", () => {
    const html = renderToStaticMarkup(createElement(PathsPanel, { projectId: "p1", params: new URLSearchParams(), open: false, onToggle: () => {}, onSelect: () => {} }));
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Common paths");
    expect(html).not.toContain("Loading paths");
  });
});

describe("paths panel on phones", () => {
  it("makes the open and close bar a 40px tap target", () => {
    const html = renderToStaticMarkup(createElement(PathsPanel, { projectId: "p1", params: new URLSearchParams(), open: false, onToggle: () => {}, onSelect: () => {} }));
    expect(html.match(/<button [^>]*aria-expanded[^>]*>/)![0]).toContain("max-sm:py-3");
  });
});

describe("paths panel", () => {
  it("asks for the same paths on live polls within a minute, whatever page or path is picked", () => {
    const at = (to: number, extra: Record<string, string> = {}) => pathsRequest(new URLSearchParams({ from: String(to - 86_400_000), to: String(to), status: "error", ...extra }));
    const minute = Date.UTC(2026, 11, 9, 13, 0, 0);
    expect(at(minute + 4_000)).toBe(at(minute + 55_000, { page: "3", sort: "cost", path: "abc123" }));
    expect(at(minute + 61_000)).not.toBe(at(minute + 4_000));
    const params = new URLSearchParams(at(minute + 4_000));
    expect(Number(params.get("to")) - Number(params.get("from"))).toBe(86_400_000);
    expect(params.get("status")).toBe("error");
  });

  it("names a path by its step names and marks one cut short", () => {
    expect(pathLabel({ steps: ["retrieval:search_docs", "llm:gpt-4.1", "tool:send_email"], truncated: false })).toBe("search_docs → gpt-4.1 → send_email");
    expect(pathLabel({ steps: ["tool:a"], truncated: true })).toBe("a → …");
  });
});

describe("percent", () => {
  it("never rounds a near miss up to 100% or a small share down to 0%", () => {
    expect(percent(1393 / 1394)).toBe("99.9%");
    expect(percent(1)).toBe("100%");
    expect(percent(0.004)).toBe("0.4%");
    expect(percent(0.104)).toBe("10%");
  });
});
