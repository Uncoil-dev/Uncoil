import { createElement, type FC } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CopyButton } from "./ui";

describe("CopyButton", () => {
  it("keeps its label in a polite live region so copy results are announced", () => {
    const html = renderToStaticMarkup(createElement(CopyButton, { text: "x", label: "Copy JSON" }));
    expect(html).toMatch(/<span aria-live="polite">Copy JSON<\/span>/);
  });
});

describe("dark widget result tiles", () => {
  it("paints only the focus tile yellow so each widget has one focal point", async () => {
    const { DStat, DStatGrid } = await import("./dark-ui");
    const html = renderToStaticMarkup(
      createElement(DStatGrid as FC<{ label: string }>, { label: "r" }, createElement(DStat, { label: "a", value: "1", focus: true }), createElement(DStat, { label: "b", value: "2" })),
    );
    expect(html.match(/bg-\[#f4d44d\]/g)).toHaveLength(1);
  });
});
