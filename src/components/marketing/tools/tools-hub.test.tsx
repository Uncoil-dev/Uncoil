import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PrivacyPath, shelves, SourceLedger, sources, ToolShelves, WhereToolsStop } from "./tools-hub";
import { PRICES_CHECKED_LABEL } from "@/lib/tools/models";
import { toolPath, tools } from "@/lib/tools/registry";

const html = (C: () => React.ReactElement) => renderToStaticMarkup(createElement(C));

describe("tools hub", () => {
  it("lists every registry tool exactly once, under a shelf", () => {
    expect(new Set(shelves.map((s) => s.group))).toEqual(new Set(tools.map((t) => t.group)));
    const out = html(ToolShelves);
    for (const t of tools) expect(out.split(`href="${toolPath(t.slug)}"`)).toHaveLength(2);
  });

  it("dates every figure it quotes", () => {
    expect(sources.every((s) => s.when.trim() && s.basis.trim())).toBe(true);
    expect(html(SourceLedger)).toContain(`Checked ${PRICES_CHECKED_LABEL}`);
  });

  it("renders the privacy path and limits without dotted borders", () => {
    for (const C of [PrivacyPath, WhereToolsStop]) expect(html(C)).not.toMatch(/dotted|dashed/);
    expect(html(PrivacyPath)).toContain("Your browser");
  });
});
