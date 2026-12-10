import type { ReactElement } from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ShelfScene, SlotsScene, TracksScene, WorkbenchScene } from "./scenes";
import { BestToolsBody, BestToolsTop, chooseCriteria } from "./best-tools-body";
import { comparisons } from "@/lib/seo-pages";
import { tools } from "@/lib/tools/registry";

const render = (C: () => ReactElement) => renderToStaticMarkup(createElement(C));

describe("directory page scenes", () => {
  it("labels every part of each scene", () => {
    const cases: [() => ReactElement, string[]][] = [
      [TracksScene, [">Other tool<", ">Uncoil<", "Evaluation built in"]],
      [SlotsScene, [">OpenTelemetry<", ">Cost<", ">Tool calls<"]],
      [ShelfScene, [">How traces get in<", ">Whole runs<", ">Where data lives<"]],
      [WorkbenchScene, [">Agent log checker<", ">Token counter<", ">JSON fixer<"]],
    ];
    for (const [C, labels] of cases) {
      const html = render(C);
      for (const l of labels) expect(html).toContain(l);
      expect(html).not.toMatch(/dotted|dashed/);
    }
  });

  it("names only tools that exist in the registry", () => {
    const names = [...render(WorkbenchScene).matchAll(/>(Agent log checker|Token counter|JSON fixer)</g)].map((m) => m[1]);
    for (const n of names) expect(tools.map((t) => t.name)).toContain(n);
    expect(names).toHaveLength(3);
  });

  it("best tools body lists every compared tool once, with a link to its comparison", () => {
    const html = render(BestToolsBody);
    for (const c of comparisons) {
      expect(html.split(`href="/compare/${c.slug}"`)).toHaveLength(2);
      expect(html).toContain(c.pickThem[0].replace(/&/g, "&amp;").replace(/'/g, "&#x27;"));
    }
    expect(chooseCriteria.map((c) => c.title)).toEqual(expect.arrayContaining(["How traces get in", "Where data lives"]));
    expect(html).not.toMatch(/dotted|dashed/);
  });

  it("best tools picker jumps to a card for every question", () => {
    const top = render(BestToolsTop);
    const body = render(BestToolsBody);
    for (const c of chooseCriteria) {
      expect(top).toContain(`href="#q-${c.id}"`);
      expect(body).toContain(`id="q-${c.id}"`);
    }
  });
});
