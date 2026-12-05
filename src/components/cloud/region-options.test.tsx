import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getAvailableRegions } from "@/lib/regions";
import { RegionPage } from "./region-pages";

const render = (regions = getAvailableRegions()) => renderToStaticMarkup(createElement(RegionPage, { regions, next: "/cloud/mode", intent: "build" }));

describe("the region picker", () => {
  it("offers only open regions as buttons and shows the rest as coming soon", () => {
    const html = render();
    const buttons = html.match(/<button[\s\S]*?<\/button>/g) ?? [];
    expect(buttons).toHaveLength(getAvailableRegions().length);
    expect(buttons[0]).toContain("Europe");
    expect(buttons[0]).not.toMatch(/\sdisabled(=|>|\s)/);
    for (const name of ["United States", "Asia", "HIPAA"]) {
      expect(buttons.join(""), name).not.toContain(name);
      expect(html, name).toContain(name);
    }
    expect(html.match(/Coming soon/g)).toHaveLength(3);
    expect(html).toContain("Japan");
    expect(html).not.toContain("<canvas");
  });

  it("stops calling a region coming soon once it is open", () => {
    const [europe] = getAvailableRegions();
    const html = render([europe, { ...europe, id: "us", name: "United States", shortName: "US" }]);
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html.match(/Coming soon/g)).toHaveLength(2);
  });

  it("uses the dark site style: dark page, live unit flips to cream on hover and does not move", () => {
    const html = render();
    expect(html).toContain("bg-[#090909] text-[#eceae3]");
    const live = (html.match(/<button[\s\S]*?<\/button>/g) ?? [])[0];
    expect(live).toContain("hover:bg-[#eceae3]");
    expect(live).not.toContain("hover:translate-x-3");
    expect(live).toContain("Traffic, illustrative");
  });
});
