import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DaysPicker } from "./days-picker";

describe("DaysPicker", () => {
  it("shows one time-range button with the chosen window, not a row of day buttons", () => {
    const html = renderToStaticMarkup(createElement(DaysPicker, { value: 30, options: [7, 30, 90], onChange: () => {} }));
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain("Last 30 days");
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).not.toContain("Last 7 days");
  });
});
