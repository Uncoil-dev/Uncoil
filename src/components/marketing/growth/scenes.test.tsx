import type { ReactElement } from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CartScene, ReferScene, ReportCardScene, SeedlingScene } from "./scenes";

const render = (C: () => ReactElement) => renderToStaticMarkup(createElement(C));

describe("growth page scenes", () => {
  it("labels every part of each scene", () => {
    const cases: [() => ReactElement, string[]][] = [
      [SeedlingScene, ["Your agent", "Free $0", "Pro $19", "Team $39", "50% off the first year"]],
      [ReferScene, [">You<", ">A friend<", "Your link, your name"]],
      [CartScene, [">Old tool<", ">Uncoil<", "turn the old one off"]],
      [ReportCardScene, [">Cost<", ">Failures<", ">Latency<"]],
    ];
    for (const [C, labels] of cases) {
      const html = render(C);
      for (const l of labels) expect(html).toContain(l);
      expect(html).not.toMatch(/dotted|dashed/);
    }
  });

  it("uses exactly one yellow grade on the report card", () => {
    expect(render(ReportCardScene).match(/bg-\[#f4d44d\] text-\[#090909\]/g)).toHaveLength(1);
  });
});
