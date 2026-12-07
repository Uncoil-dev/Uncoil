import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DField, DMetric } from "./cost-ui";

describe("cost widget kit", () => {
  it("ties each field label and hint to its input", () => {
    const html = renderToStaticMarkup(createElement(DField, { label: "Calls per month", hint: "Model calls", value: 5, onChange: () => {} }));
    const id = /<label for="([^"]+)"/.exec(html)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`id="${id}"`);
    expect(html).toContain(`aria-describedby="${id}-hint"`);
  });

  it("paints only the focal metric yellow", () => {
    const focal = renderToStaticMarkup(createElement(DMetric, { label: "A", value: "$1", focal: true }));
    const plain = renderToStaticMarkup(createElement(DMetric, { label: "B", value: "$2" }));
    expect(focal).toContain("bg-[#f4d44d]");
    expect(plain).not.toContain("bg-[#f4d44d]");
  });
});
