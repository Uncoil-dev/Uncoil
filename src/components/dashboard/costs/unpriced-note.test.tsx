import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { UnpricedNote } from "./unpriced-note";

const render = (unpricedCalls: number) =>
  renderToStaticMarkup(createElement(UnpricedNote, { projectId: "p_1", unpricedCalls, modelCalls: 40 }));

describe("UnpricedNote", () => {
  it("links to Model Definitions when calls have no price", () => {
    const html = render(3);
    expect(html).toContain('role="note"');
    expect(html).toContain('href="/dashboard/p_1/settings?tab=Model%20Definitions"');
    expect(html).toContain("Add a price");
  });

  it("renders nothing when every call is priced", () => {
    expect(render(0)).toBe("");
  });
});
