import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { COLUMN_DEFS, DEFAULT_COLUMNS, metaColumn } from "@/lib/trace-columns";
import { ColumnsMenu } from "./trace-columns";

const render = (columns: string[]) => renderToStaticMarkup(createElement(ColumnsMenu, { projectId: "p1", rangeParams: new URLSearchParams("range=7d"), columns, onToggle: () => {}, onReset: () => {} }));

describe("Columns button", () => {
  it("shows chosen columns out of every built-in column before the panel is opened", () => {
    expect(render(DEFAULT_COLUMNS)).toContain(`Columns ${DEFAULT_COLUMNS.length}/${COLUMN_DEFS.length}<`);
  });

  it("counts a chosen metadata column on both sides", () => {
    expect(render([...DEFAULT_COLUMNS, metaColumn("customer")])).toContain(`Columns ${DEFAULT_COLUMNS.length + 1}/${COLUMN_DEFS.length + 1}<`);
  });
});
