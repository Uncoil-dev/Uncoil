// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TraceMoreMenu, isActionTarget, moreKeyAction, moreLabel, outsidePress } from "./trace-more-menu";

const render = (activeCount: number) => renderToStaticMarkup(createElement(TraceMoreMenu, { activeCount } as { activeCount: number; children: never }, createElement("button", { type: "button", "data-more-close": "" }, "Export CSV")));

describe("TraceMoreMenu", () => {
  it("has a visible Close button on phones that closes the sheet", () => {
    const html = render(0);
    expect(html).toMatch(/<button [^>]*data-more-close=""[^>]*sm:hidden[^>]*>Close<\/button>/);
  });

  it("renders a collapsed More button on phones and keeps the items mounted", () => {
    const html = render(0);
    const button = html.match(/<button [^>]*aria-label="More"[^>]*>/)![0];
    expect(button).toContain('aria-haspopup="true"');
    expect(button).toContain('aria-expanded="false"');
    expect(button).toContain("sm:hidden");
    expect(button).toContain("h-10");
    expect(html.match(/<div [^>]*role="group"[^>]*>/)![0]).toContain("max-sm:hidden");
    expect(html).toContain("Export CSV");
  });

  it("shows how many quick filters are on, to screen readers and by sight", () => {
    const html = render(2);
    expect(html).toContain('aria-label="More, 2 quick filters active"');
    expect(html).toContain(">2</span>");
    expect(moreLabel(1)).toBe("More, 1 quick filter active");
  });
});

describe("More menu behaviour", () => {
  it("closes on Escape, but lets an open Saved views or Columns dialog close first", () => {
    expect(moreKeyAction("Escape", true, false)).toBe("close");
    expect(moreKeyAction("Escape", true, true)).toBe("ignore");
    expect(moreKeyAction("Enter", true, false)).toBe("ignore");
    expect(moreKeyAction("Escape", false, false)).toBe("ignore");
  });

  it("closes on a press outside the button and the sheet only", () => {
    const inside = {};
    const outside = {};
    const box = { contains: (node: unknown) => node === inside };
    expect(outsidePress(outside, box, null)).toBe(true);
    expect(outsidePress(inside, null, box)).toBe(false);
  });

  it("closes after items marked as actions and stays open for the others", () => {
    expect(isActionTarget({ closest: (selector) => (selector === "[data-more-close]" ? {} : null) })).toBe(true);
    expect(isActionTarget({ closest: () => null })).toBe(false);
    expect(isActionTarget(null)).toBe(false);
  });
});
