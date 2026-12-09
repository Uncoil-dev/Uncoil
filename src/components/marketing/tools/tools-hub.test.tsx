// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OnceVsAlways, shelves, sources, ToolFacts, ToolsHero } from "./tools-hub";
import { toolIcon } from "./tool-icons";
import { PRICES_CHECKED_LABEL } from "@/lib/tools/models";
import { getTool, toolPath, tools } from "@/lib/tools/registry";

describe("tools hub", () => {
  it("lists every registry tool exactly once, under a shelf", () => {
    expect(new Set(shelves.map((s) => s.group))).toEqual(new Set(tools.map((t) => t.group)));
    const out = renderToStaticMarkup(createElement(ToolsHero));
    for (const t of tools) expect(out.split(`href="${toolPath(t.slug)}"`)).toHaveLength(2);
    expect(out.match(/<h1/g)).toHaveLength(1);
  });

  it("gives every tool a 12 by 12 pixel icon", () => {
    for (const t of tools) {
      const icon = toolIcon(t);
      expect(icon).toHaveLength(12);
      for (const row of icon) expect(row).toMatch(/^[.#y]{12}$/);
    }
  });

  it("dates every figure it quotes", () => {
    expect(sources.every((s) => s.when.trim() && s.basis.trim())).toBe(true);
    expect(renderToStaticMarkup(createElement(ToolFacts))).toContain(`Checked ${PRICES_CHECKED_LABEL}`);
  });

  it("shows a tool's own limit when given one", () => {
    const tool = getTool("token-counter");
    const out = renderToStaticMarkup(createElement(OnceVsAlways, { tool }));
    expect(out).toContain(tool.trackLine.replace(/'/g, "&#x27;"));
    expect(out).not.toMatch(/dotted|dashed/);
  });
});
