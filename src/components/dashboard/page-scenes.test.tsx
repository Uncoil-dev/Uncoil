import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PageScene, sceneLabels, type PageSceneKind } from "./page-scenes";

describe("PageScene", () => {
  it("renders each scene with its own labels", () => {
    for (const kind of Object.keys(sceneLabels) as PageSceneKind[]) {
      const html = renderToStaticMarkup(createElement(PageScene, { kind }));
      expect(html).toContain(sceneLabels[kind].left);
      expect(html).toContain(sceneLabels[kind].aria);
    }
    expect(renderToStaticMarkup(createElement(PageScene, { kind: "settings" }))).toContain("Redaction");
  });
});
