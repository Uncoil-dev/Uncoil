import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getAvailableRegions } from "@/lib/regions";
import { RegionOptions } from "./region-options";

const render = (regions = getAvailableRegions()) => renderToStaticMarkup(createElement(RegionOptions, { regions, next: "/cloud/mode", intent: "build" }));

describe("the region picker", () => {
  it("offers only open regions as buttons and lists the rest as coming soon", () => {
    const html = render();
    const buttons = html.match(/<button[\s\S]*?<\/button>/g) ?? [];
    expect(buttons).toHaveLength(getAvailableRegions().length);
    expect(buttons[0]).toContain("Europe");
    expect(buttons[0]).not.toMatch(/\sdisabled(=|>|\s)/);
    for (const name of ["United States", "Asia", "Japan", "HIPAA"]) {
      const row = html.match(new RegExp(`<li[^>]*>(?:(?!</li>)[\\s\\S])*${name}[\\s\\S]*?</li>`))?.[0] ?? "";
      expect(row, name).toContain("Coming soon");
      expect(row, name).not.toContain("<button");
    }
    expect(html).not.toContain("<canvas");
  });

  it("stops calling a region coming soon once it is open", () => {
    const [europe] = getAvailableRegions();
    const html = render([europe, { ...europe, id: "us", name: "United States", shortName: "US" }]);
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html.match(/Coming soon/g)).toHaveLength(3);
  });
});
